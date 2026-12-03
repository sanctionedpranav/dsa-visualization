#!/usr/bin/env python3
"""
Clang AST-based C/C++ instrumenter and trace runtime generator.
Supports both standalone programs (with main()) and LeetCode-style snippets
(e.g., `class Solution { ... };` without main() or standard #includes).
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile


def strip_comments(src: str) -> str:
    no_block = re.sub(r"/\*[\s\S]*?\*/", "", src)
    return re.sub(r"//.*", "", no_block)


def get_line_offsets(src: str):
    offsets = [0]
    for i, ch in enumerate(src):
        if ch == "\n":
            offsets.append(i + 1)
    return offsets


def offset_to_line(offset: int, line_offsets):
    lo, hi = 0, len(line_offsets) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if line_offsets[mid] <= offset:
            lo = mid + 1
        else:
            hi = mid - 1
    return hi + 1


def extract_range(node):
    r = node.get("range")
    if not r:
        return None
    b = r.get("begin", {})
    e = r.get("end", {})
    bo = b.get("offset")
    eo = e.get("offset")
    if bo is None or eo is None:
        return None
    tok_len = e.get("tokLen", 0)
    return bo, eo + tok_len


def advance_past_semicolon(end_offset: int, src_bytes: bytes) -> int:
    n = len(src_bytes)
    i = end_offset
    while i < n and src_bytes[i:i + 1] in (b" ", b"\t", b"\r", b"\n"):
        i += 1
    if i < n and src_bytes[i:i + 1] == b";":
        return i + 1
    return end_offset


def is_user_node(node, target_file: str):
    loc = node.get("loc", {})
    if "includedFrom" in loc:
        return False
    f = loc.get("file")
    if f and os.path.basename(f) != os.path.basename(target_file):
        return False
    r = node.get("range", {}).get("begin", {})
    if "includedFrom" in r:
        return False
    rf = r.get("file")
    if rf and os.path.basename(rf) != os.path.basename(target_file):
        return False
    return True


def collect_records(ast_root, target_file: str, code: str):
    records = []
    unnamed_records = {}
    seen_names = set()
    current_file = target_file

    for node in ast_root.get("inner", []):
        if not isinstance(node, dict):
            continue
        loc_file = node.get("loc", {}).get("file") or node.get("range", {}).get("begin", {}).get("file")
        if loc_file:
            current_file = loc_file
        if os.path.basename(current_file) != os.path.basename(target_file):
            continue
        if "includedFrom" in node.get("loc", {}) or "includedFrom" in node.get("range", {}).get("begin", {}):
            continue

        kind = node.get("kind")
        r = extract_range(node)
        if not r:
            continue

        if kind in ("RecordDecl", "CXXRecordDecl") and node.get("completeDefinition"):
            fields = []
            for child in node.get("inner", []):
                if child.get("kind") == "FieldDecl":
                    fname = child.get("name")
                    ftype = child.get("type", {}).get("qualType", "")
                    if fname:
                        fields.append((fname, ftype))
            name = node.get("name")
            if name and name not in seen_names and re.search(rf"\b(?:struct|class)\s+{re.escape(name)}\b", code):
                seen_names.add(name)
                records.append((name, fields, r[1]))
            elif not name and node.get("id"):
                unnamed_records[node["id"]] = fields
        elif kind == "TypedefDecl":
            tname = node.get("name")
            for child in node.get("inner", []):
                if isinstance(child, dict) and child.get("kind") == "ElaboratedType":
                    did = child.get("ownedTagDecl", {}).get("id")
                    if tname and did in unnamed_records and tname not in seen_names:
                        seen_names.add(tname)
                        records.append((tname, unnamed_records[did], r[1]))

    return records


def build_struct_serializer(name: str, fields: list) -> str:
    field_lines = []
    for fname, _ftype in fields:
        field_lines.append(
            f'        out += "\\"{fname}\\":";\n'
            f'        out += dsa_val(p->{fname}, heap, id_map, counter);\n'
            f'        out += ",";'
        )
    fields_code = "\n".join(field_lines)
    return f"""
namespace __dsa {{
inline std::string dsa_serialize_ptr(const {name}* p, std::unordered_map<std::string, std::string>& heap, std::unordered_map<const void*, std::string>& id_map, int& counter);
inline std::string dsa_val(const {name}* p, std::unordered_map<std::string, std::string>& heap, std::unordered_map<const void*, std::string>& id_map, int& counter);
inline std::string dsa_val({name}* p, std::unordered_map<std::string, std::string>& heap, std::unordered_map<const void*, std::string>& id_map, int& counter);
inline std::string dsa_val(const {name}& ref, std::unordered_map<std::string, std::string>& heap, std::unordered_map<const void*, std::string>& id_map, int& counter);
inline std::string dsa_serialize_ptr(const {name}* p, std::unordered_map<std::string, std::string>& heap, std::unordered_map<const void*, std::string>& id_map, int& counter) {{
    if (!p) return "null";
    std::string id = ptr_id((const void*)p);
    auto it = id_map.find((const void*)p);
    if (it != id_map.end()) return "{{\\"ref\\":\\"" + it->second + "\\"}}";
    id_map[(const void*)p] = id;
    (void)counter;
    std::string out = "{{\\"kind\\":\\"object\\",\\"typeName\\":\\"{name}\\",\\"fields\\":{{";
{fields_code}
    if (!out.empty() && out.back() == ',') out.pop_back();
    out += "}}}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}
inline std::string dsa_val(const {name}* p, std::unordered_map<std::string, std::string>& heap, std::unordered_map<const void*, std::string>& id_map, int& counter) {{
    return dsa_serialize_ptr(p, heap, id_map, counter);
}}
inline std::string dsa_val({name}* p, std::unordered_map<std::string, std::string>& heap, std::unordered_map<const void*, std::string>& id_map, int& counter) {{
    return dsa_serialize_ptr((const {name}*)p, heap, id_map, counter);
}}
inline std::string dsa_val(const {name}& ref, std::unordered_map<std::string, std::string>& heap, std::unordered_map<const void*, std::string>& id_map, int& counter) {{
    return dsa_serialize_ptr(&ref, heap, id_map, counter);
}}
template <>
struct DsaStructSerializer<{name}> {{
    static constexpr bool available = true;
    static std::string serialize(const {name}* p, std::unordered_map<std::string, std::string>& heap, std::unordered_map<const void*, std::string>& id_map, int& counter) {{
        return dsa_serialize_ptr(p, heap, id_map, counter);
    }}
}};
}}
"""


CPP_STDLIB_HEADER = """#ifndef __DSA_STDLIB_PCH
#define __DSA_STDLIB_PCH 1
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <sstream>
#include <string>
#include <array>
#include <vector>
#include <deque>
#include <list>
#include <forward_list>
#include <map>
#include <set>
#include <unordered_map>
#include <unordered_set>
#include <queue>
#include <stack>
#include <bitset>
#include <tuple>
#include <algorithm>
#include <cmath>
#include <climits>
#include <numeric>
#include <iterator>
#include <functional>
#include <utility>
#include <type_traits>
#endif
"""


def get_cpp_cache_dir() -> str:
    preferred = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".cache", "cpp"))
    try:
        os.makedirs(preferred, exist_ok=True)
        probe = os.path.join(preferred, ".write_test")
        with open(probe, "w", encoding="utf-8") as f:
            f.write("1")
        os.remove(probe)
        return preferred
    except OSError:
        fallback = os.path.join(tempfile.gettempdir(), "dsa_cpp_cache")
        os.makedirs(fallback, exist_ok=True)
        return fallback


def ensure_cpp_pch() -> str | None:
    cache_dir = get_cpp_cache_dir()
    hpp_path = os.path.join(cache_dir, "stdlib.hpp")
    pch_path = os.path.join(cache_dir, "stdlib.hpp.pch")
    meta_path = os.path.join(cache_dir, "stdlib.meta")

    ver = ""
    try:
        v_proc = subprocess.run(["clang++", "--version"], capture_output=True, text=True, timeout=5)
        ver = (v_proc.stdout or "").splitlines()[0] if v_proc.returncode == 0 else ""
    except Exception:
        pass

    expected_meta = f"{ver}\n{hashlib.sha256(CPP_STDLIB_HEADER.encode('utf-8')).hexdigest()}"
    if os.path.exists(pch_path) and os.path.exists(meta_path):
        try:
            with open(meta_path, "r", encoding="utf-8") as mf:
                if mf.read() == expected_meta:
                    return pch_path
        except OSError:
            pass

    with open(hpp_path, "w", encoding="utf-8") as hf:
        hf.write(CPP_STDLIB_HEADER)

    tmp_pch = os.path.join(cache_dir, f"stdlib.{os.getpid()}.pch")
    try:
        proc = subprocess.run(
            ["clang++", "-std=c++17", "-O0", "-w", "-x", "c++-header", hpp_path, "-o", tmp_pch],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if proc.returncode == 0 and os.path.exists(tmp_pch):
            os.replace(tmp_pch, pch_path)
            with open(meta_path, "w", encoding="utf-8") as mf:
                mf.write(expected_meta)
            return pch_path
    except Exception:
        pass
    if os.path.exists(tmp_pch):
        try:
            os.remove(tmp_pch)
        except OSError:
            pass
    return None


def build_cpp_runtime_header(trace_path: str, stdout_path: str, max_steps: int):
    tp = trace_path.replace("\\", "\\\\").replace('"', '\\"')
    sp = stdout_path.replace("\\", "\\\\").replace('"', '\\"')

    return f"""
#ifndef __DSA_STDLIB_PCH
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <sstream>
#include <string>
#include <array>
#include <vector>
#include <deque>
#include <list>
#include <forward_list>
#include <map>
#include <set>
#include <unordered_map>
#include <unordered_set>
#include <queue>
#include <stack>
#include <bitset>
#include <tuple>
#include <iterator>
#include <functional>
#include <utility>
#include <type_traits>
#endif

namespace __dsa {{

inline std::string ptr_id(const void* p) {{
    char buf[32];
    std::snprintf(buf, sizeof(buf), "p_%p", p);
    return std::string(buf);
}}

inline std::string json_escape(const std::string& s) {{
    std::string out = "\\"";
    for (unsigned char c : s) {{
        switch (c) {{
            case '"': out += "\\\\\\""; break;
            case '\\\\': out += "\\\\\\\\"; break;
            case '\\b': out += "\\\\b"; break;
            case '\\f': out += "\\\\f"; break;
            case '\\n': out += "\\\\n"; break;
            case '\\r': out += "\\\\r"; break;
            case '\\t': out += "\\\\t"; break;
            default:
                if (c < 0x20) {{
                    char buf[8];
                    std::snprintf(buf, sizeof(buf), "\\\\u%04x", c);
                    out += buf;
                }} else {{
                    out += (char)c;
                }}
        }}
    }}
    out += "\\"";
    return out;
}}

using HeapMap = std::unordered_map<std::string, std::string>;
using IdMap = std::unordered_map<const void*, std::string>;

inline std::string dsa_val(bool v, HeapMap&, IdMap&, int&) {{
    return v ? "true" : "false";
}}
inline std::string dsa_val(char v, HeapMap&, IdMap&, int&) {{
    return json_escape(std::string(1, v));
}}
inline std::string dsa_val(int v, HeapMap&, IdMap&, int&) {{
    return std::to_string(v);
}}
inline std::string dsa_val(long v, HeapMap&, IdMap&, int&) {{
    return std::to_string(v);
}}
inline std::string dsa_val(long long v, HeapMap&, IdMap&, int&) {{
    return std::to_string(v);
}}
inline std::string dsa_val(unsigned int v, HeapMap&, IdMap&, int&) {{
    return std::to_string(v);
}}
inline std::string dsa_val(unsigned long v, HeapMap&, IdMap&, int&) {{
    return std::to_string(v);
}}
inline std::string dsa_val(unsigned long long v, HeapMap&, IdMap&, int&) {{
    return std::to_string(v);
}}
inline std::string dsa_val(float v, HeapMap&, IdMap&, int&) {{
    return std::to_string(v);
}}
inline std::string dsa_val(double v, HeapMap&, IdMap&, int&) {{
    return std::to_string(v);
}}
inline std::string dsa_val(const std::string& v, HeapMap&, IdMap&, int&) {{
    return json_escape(v);
}}
inline std::string dsa_val(const char* v, HeapMap&, IdMap&, int&) {{
    return v ? json_escape(std::string(v)) : "null";
}}
inline std::string dsa_val(char* v, HeapMap&, IdMap&, int&) {{
    return v ? json_escape(std::string(v)) : "null";
}}
inline std::string dsa_val(std::nullptr_t, HeapMap&, IdMap&, int&) {{
    return "null";
}}

inline std::unordered_map<const void*, std::size_t>& known_array_sizes() {{
    static std::unordered_map<const void*, std::size_t> m;
    return m;
}}

template <int N>
struct DsaRank : DsaRank<N - 1> {{}};
template <>
struct DsaRank<0> {{}};

template <typename T, typename Enable = void>
struct DsaStructSerializer {{
    static constexpr bool available = false;
    static std::string serialize(const T*, HeapMap&, IdMap&, int&) {{ return "null"; }}
}};

template <typename T>
inline std::string dsa_val(const T& v, HeapMap& heap, IdMap& id_map, int& counter);

inline std::string dsa_val(const std::vector<bool>& vec, HeapMap& heap, IdMap& id_map, int& counter);

template <typename T, std::size_t N>
inline std::string dsa_val(const T (&arr)[N], HeapMap& heap, IdMap& id_map, int& counter);

template <typename Iter>
inline std::string dsa_seq_impl(const void* ptr, Iter begin_it, Iter end_it, const char* type_name, HeapMap& heap, IdMap& id_map, int& counter) {{
    std::string id = ptr ? ptr_id(ptr) : ("c_" + std::to_string(++counter));
    if (ptr) {{
        auto it = id_map.find(ptr);
        if (it != id_map.end()) return "{{\\"ref\\":\\"" + it->second + "\\"}}";
        id_map[ptr] = id;
    }}
    std::string out = "{{\\"kind\\":\\"array\\",";
    if (type_name && type_name[0]) {{
        out += "\\"typeName\\":\\"" + std::string(type_name) + "\\",";
    }}
    out += "\\"items\\":[";
    int c = 0;
    for (auto cur = begin_it; cur != end_it && c < 200; ++cur, ++c) {{
        if (c > 0) out += ",";
        out += dsa_val(*cur, heap, id_map, counter);
    }}
    out += "]}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}

template <typename K, typename V, typename Iter>
inline std::string dsa_map_impl(const void* ptr, Iter begin_it, Iter end_it, HeapMap& heap, IdMap& id_map, int& counter) {{
    std::string id = ptr_id(ptr);
    auto it = id_map.find(ptr);
    if (it != id_map.end()) return "{{\\"ref\\":\\"" + it->second + "\\"}}";
    id_map[ptr] = id;
    std::string out = "{{\\"kind\\":\\"map\\",\\"entries\\":[";
    int c = 0;
    for (auto cur = begin_it; cur != end_it && c < 100; ++cur, ++c) {{
        if (c > 0) out += ",";
        std::string key_str;
        if constexpr (std::is_same_v<K, std::string>) key_str = json_escape(cur->first);
        else if constexpr (std::is_same_v<K, char>) key_str = json_escape(std::string(1, cur->first));
        else if constexpr (std::is_arithmetic_v<K>) key_str = json_escape(std::to_string(cur->first));
        else key_str = json_escape("<key>");
        out += "[" + key_str + "," + dsa_val(cur->second, heap, id_map, counter) + "]";
    }}
    out += "]}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}

template <typename Iter>
inline std::string dsa_set_impl(const void* ptr, Iter begin_it, Iter end_it, HeapMap& heap, IdMap& id_map, int& counter) {{
    std::string id = ptr_id(ptr);
    auto it = id_map.find(ptr);
    if (it != id_map.end()) return "{{\\"ref\\":\\"" + it->second + "\\"}}";
    id_map[ptr] = id;
    std::string out = "{{\\"kind\\":\\"set\\",\\"items\\":[";
    int c = 0;
    for (auto cur = begin_it; cur != end_it && c < 100; ++cur, ++c) {{
        if (c > 0) out += ",";
        out += dsa_val(*cur, heap, id_map, counter);
    }}
    out += "]}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}

// Tier 6: Instrumented structs passed by value
template <typename T>
inline typename std::enable_if<DsaStructSerializer<std::remove_cv_t<T>>::available, std::string>::type
dsa_dispatch(const T& obj, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<6>) {{
    using BaseT = std::remove_cv_t<T>;
    return DsaStructSerializer<BaseT>::serialize(&obj, heap, id_map, counter);
}}

// Tier 5: Pointers (instrumented struct pointers, registered raw arrays & generic pointers)
template <typename T>
inline typename std::enable_if<std::is_pointer<T>::value, std::string>::type
dsa_dispatch(T p, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<5>) {{
    if (!p) return "null";
    using ElemT = std::remove_cv_t<std::remove_pointer_t<T>>;
    if constexpr (DsaStructSerializer<ElemT>::available) {{
        return DsaStructSerializer<ElemT>::serialize((const ElemT*)p, heap, id_map, counter);
    }}
    if constexpr (std::is_arithmetic_v<ElemT> && !std::is_same_v<ElemT, char>) {{
        auto sz_it = known_array_sizes().find((const void*)p);
        if (sz_it != known_array_sizes().end()) {{
            std::string id = ptr_id((const void*)p);
            auto it = id_map.find((const void*)p);
            if (it != id_map.end()) return "{{\\"ref\\":\\"" + it->second + "\\"}}";
            id_map[(const void*)p] = id;
            std::size_t n = sz_it->second > 200 ? 200 : sz_it->second;
            std::string out = "{{\\"kind\\":\\"array\\",\\"items\\":[";
            for (std::size_t i = 0; i < n; ++i) {{
                if (i > 0) out += ",";
                out += dsa_val(p[i], heap, id_map, counter);
            }}
            out += "]}}";
            heap[id] = out;
            return "{{\\"ref\\":\\"" + id + "\\"}}";
        }}
    }}
    char buf[32];
    std::snprintf(buf, sizeof(buf), "%p", (const void*)p);
    return json_escape(std::string(buf));
}}

// Tier 4: Explicit STL containers & adaptors
template <typename T>
inline std::string dsa_dispatch(const std::vector<T>& vec, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_seq_impl((const void*)&vec, vec.begin(), vec.end(), "", heap, id_map, counter);
}}

template <typename T>
inline std::string dsa_dispatch(const std::deque<T>& dq, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_seq_impl((const void*)&dq, dq.begin(), dq.end(), "deque", heap, id_map, counter);
}}

template <typename T>
inline std::string dsa_dispatch(const std::list<T>& lst, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_seq_impl((const void*)&lst, lst.begin(), lst.end(), "", heap, id_map, counter);
}}

template <typename T, std::size_t N>
inline std::string dsa_dispatch(const std::array<T, N>& arr, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_seq_impl((const void*)&arr, arr.begin(), arr.end(), "", heap, id_map, counter);
}}

template <typename K, typename V>
inline std::string dsa_dispatch(const std::map<K, V>& m, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_map_impl<K, V>((const void*)&m, m.begin(), m.end(), heap, id_map, counter);
}}

template <typename K, typename V>
inline std::string dsa_dispatch(const std::unordered_map<K, V>& m, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_map_impl<K, V>((const void*)&m, m.begin(), m.end(), heap, id_map, counter);
}}

template <typename K, typename V>
inline std::string dsa_dispatch(const std::multimap<K, V>& m, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_map_impl<K, V>((const void*)&m, m.begin(), m.end(), heap, id_map, counter);
}}

template <typename K, typename V>
inline std::string dsa_dispatch(const std::unordered_multimap<K, V>& m, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_map_impl<K, V>((const void*)&m, m.begin(), m.end(), heap, id_map, counter);
}}

template <typename T>
inline std::string dsa_dispatch(const std::set<T>& s, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_set_impl((const void*)&s, s.begin(), s.end(), heap, id_map, counter);
}}

template <typename T>
inline std::string dsa_dispatch(const std::unordered_set<T>& s, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_set_impl((const void*)&s, s.begin(), s.end(), heap, id_map, counter);
}}

template <typename T>
inline std::string dsa_dispatch(const std::multiset<T>& s, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_set_impl((const void*)&s, s.begin(), s.end(), heap, id_map, counter);
}}

template <typename T>
inline std::string dsa_dispatch(const std::unordered_multiset<T>& s, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    return dsa_set_impl((const void*)&s, s.begin(), s.end(), heap, id_map, counter);
}}

template <typename T, typename Container>
inline std::string dsa_dispatch(const std::queue<T, Container>& orig_q, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    auto q = orig_q;
    std::string id = "c_" + std::to_string(++counter);
    std::string out = "{{\\"kind\\":\\"array\\",\\"typeName\\":\\"queue\\",\\"items\\":[";
    int c = 0;
    while (!q.empty() && c < 100) {{
        if (c > 0) out += ",";
        out += dsa_val(q.front(), heap, id_map, counter);
        q.pop();
        c++;
    }}
    out += "]}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}

template <typename T, typename Container>
inline std::string dsa_dispatch(const std::stack<T, Container>& orig_st, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    auto st = orig_st;
    std::vector<T> tmp;
    while (!st.empty() && tmp.size() < 100) {{
        tmp.push_back(st.top());
        st.pop();
    }}
    std::string id = "c_" + std::to_string(++counter);
    std::string out = "{{\\"kind\\":\\"array\\",\\"typeName\\":\\"stack\\",\\"items\\":[";
    for (int i = (int)tmp.size() - 1; i >= 0; --i) {{
        if (i < (int)tmp.size() - 1) out += ",";
        out += dsa_val(tmp[i], heap, id_map, counter);
    }}
    out += "]}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}

template <typename T, typename Container, typename Cmp>
inline std::string dsa_dispatch(const std::priority_queue<T, Container, Cmp>& orig_pq, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    auto pq = orig_pq;
    std::string id = "c_" + std::to_string(++counter);
    std::string out = "{{\\"kind\\":\\"array\\",\\"typeName\\":\\"priority_queue\\",\\"items\\":[";
    int c = 0;
    while (!pq.empty() && c < 100) {{
        if (c > 0) out += ",";
        out += dsa_val(pq.top(), heap, id_map, counter);
        pq.pop();
        c++;
    }}
    out += "]}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}

template <typename A, typename B>
inline std::string dsa_dispatch(const std::pair<A, B>& pr, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<4>) {{
    std::string id = "c_" + std::to_string(++counter);
    std::string out = "{{\\"kind\\":\\"array\\",\\"items\\":[" + dsa_val(pr.first, heap, id_map, counter) + "," + dsa_val(pr.second, heap, id_map, counter) + "]}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}

// Tier 3: Generic iterable fallback (forward_list, initializer_list, custom ranges)
template <typename T>
inline auto dsa_dispatch(const T& container, HeapMap& heap, IdMap& id_map, int& counter, DsaRank<3>)
    -> decltype(std::begin(container), std::end(container), std::string()) {{
    return dsa_seq_impl((const void*)&container, std::begin(container), std::end(container), "", heap, id_map, counter);
}}

// Tier 2: Generic arithmetic / enum scalars (short, size_t, long double, enums)
template <typename T>
inline typename std::enable_if<std::is_arithmetic<T>::value || std::is_enum<T>::value, std::string>::type
dsa_dispatch(const T& v, HeapMap&, IdMap&, int&, DsaRank<2>) {{
    if constexpr (std::is_enum<T>::value) {{
        return std::to_string(static_cast<long long>(v));
    }} else {{
        return std::to_string(v);
    }}
}}

// Tier 1: Bitset support
template <std::size_t N>
inline std::string dsa_dispatch(const std::bitset<N>& bs, HeapMap&, IdMap&, int&, DsaRank<1>) {{
    return json_escape(bs.to_string());
}}

// Tier 0: Catch-all fallback so arbitrary types (lambdas, tuples, streams, custom classes) never break compilation
template <typename T>
inline std::string dsa_dispatch(const T&, HeapMap&, IdMap&, int&, DsaRank<0>) {{
    return json_escape("<object>");
}}

inline std::string dsa_val(const std::vector<bool>& vec, HeapMap& heap, IdMap& id_map, int& counter) {{
    std::string id = ptr_id((const void*)&vec);
    auto it = id_map.find((const void*)&vec);
    if (it != id_map.end()) return "{{\\"ref\\":\\"" + it->second + "\\"}}";
    id_map[(const void*)&vec] = id;
    std::string out = "{{\\"kind\\":\\"array\\",\\"items\\":[";
    std::size_t limit = vec.size() > 200 ? 200 : vec.size();
    for (std::size_t i = 0; i < limit; ++i) {{
        if (i > 0) out += ",";
        out += vec[i] ? "true" : "false";
    }}
    out += "]}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}

template <typename T, std::size_t N>
inline std::string dsa_val(const T (&arr)[N], HeapMap& heap, IdMap& id_map, int& counter) {{
    known_array_sizes()[(const void*)arr] = N;
    std::string id = ptr_id((const void*)arr);
    auto it = id_map.find((const void*)arr);
    if (it != id_map.end()) return "{{\\"ref\\":\\"" + it->second + "\\"}}";
    id_map[(const void*)arr] = id;
    std::string out = "{{\\"kind\\":\\"array\\",\\"items\\":[";
    std::size_t limit = N > 200 ? 200 : N;
    for (std::size_t i = 0; i < limit; ++i) {{
        if (i > 0) out += ",";
        out += dsa_val(arr[i], heap, id_map, counter);
    }}
    out += "]}}";
    heap[id] = out;
    return "{{\\"ref\\":\\"" + id + "\\"}}";
}}

template <typename T>
inline std::string dsa_val(const T& v, HeapMap& heap, IdMap& id_map, int& counter) {{
    return dsa_dispatch(v, heap, id_map, counter, DsaRank<6>{{}});
}}

template <typename T>
inline std::string dsa_format_output(const T& v, HeapMap& heap, IdMap& id_map, int& counter);

template <typename T>
inline std::string dsa_format_output(const std::vector<T>& vec, HeapMap& heap, IdMap& id_map, int& counter);

template <typename A, typename B>
inline std::string dsa_format_output(const std::pair<A, B>& pr, HeapMap& heap, IdMap& id_map, int& counter);

inline std::string dsa_format_output(bool v, HeapMap&, IdMap&, int&) {{
    return v ? "true" : "false";
}}
inline std::string dsa_format_output(char v, HeapMap&, IdMap&, int&) {{
    return std::string(1, v);
}}
inline std::string dsa_format_output(const std::string& v, HeapMap&, IdMap&, int&) {{
    return v;
}}
inline std::string dsa_format_output(const char* v, HeapMap&, IdMap&, int&) {{
    return v ? std::string(v) : "null";
}}

template <typename T>
inline std::string dsa_format_output(const std::vector<T>& vec, HeapMap& heap, IdMap& id_map, int& counter) {{
    std::string out = "[";
    for (std::size_t i = 0; i < vec.size() && i < 100; ++i) {{
        if (i > 0) out += ", ";
        if constexpr (std::is_same_v<T, std::string>) {{
            out += json_escape(vec[i]);
        }} else {{
            out += dsa_format_output(vec[i], heap, id_map, counter);
        }}
    }}
    out += "]";
    return out;
}}

template <typename A, typename B>
inline std::string dsa_format_output(const std::pair<A, B>& pr, HeapMap& heap, IdMap& id_map, int& counter) {{
    return "[" + dsa_format_output(pr.first, heap, id_map, counter) + ", " +
           dsa_format_output(pr.second, heap, id_map, counter) + "]";
}}

template <typename T>
inline std::string dsa_format_output(const T& v, HeapMap& heap, IdMap& id_map, int& counter) {{
    if constexpr (std::is_arithmetic_v<T>) {{
        std::ostringstream oss;
        oss << v;
        return oss.str();
    }} else {{
        return dsa_val(v, heap, id_map, counter);
    }}
}}

struct State {{
    FILE* trace_fp = nullptr;
    int step = 0;
    bool initialized = false;
    std::vector<std::string> call_stack;
    std::vector<std::string> stack_locals;
    std::vector<HeapMap> stack_heaps;

    ~State() {{
        if (trace_fp) {{
            std::fclose(trace_fp);
            trace_fp = nullptr;
        }}
    }}
}};

inline State& state() {{
    static State s;
    if (!s.initialized) {{
        s.initialized = true;
        std::freopen("{sp}", "w", stdout);
        s.trace_fp = std::fopen("{tp}", "w");
    }}
    return s;
}}

inline std::string read_stdout_so_far() {{
    std::cout.flush();
    std::fflush(stdout);
    FILE* f = std::fopen("{sp}", "r");
    if (!f) return "";
    std::string buf;
    char tmp[1024];
    while (buf.size() < 16384) {{
        std::size_t n = std::fread(tmp, 1, sizeof(tmp), f);
        if (n == 0) break;
        buf.append(tmp, n);
    }}
    std::fclose(f);
    if (buf.size() > 16384) buf.resize(16384);
    return buf;
}}

struct ScopeGuard {{
    ScopeGuard(const char* fn) {{
        auto& st = state();
        st.call_stack.push_back(fn);
        st.stack_locals.push_back("{{}}");
        st.stack_heaps.push_back(HeapMap{{}});
    }}
    ~ScopeGuard() {{
        auto& st = state();
        if (!st.call_stack.empty()) st.call_stack.pop_back();
        if (!st.stack_locals.empty()) st.stack_locals.pop_back();
        if (!st.stack_heaps.empty()) st.stack_heaps.pop_back();
    }}
}};

inline void emit_frame(int line, const std::string& locals_json, const HeapMap& frame_heap) {{
    auto& st = state();
    if (st.step >= {max_steps}) {{
        if (st.trace_fp) {{
            std::fprintf(st.trace_fp, "__DSA_MAX_STEPS__\\n");
            std::fflush(st.trace_fp);
        }}
        std::exit(0);
    }}
    if (!st.stack_locals.empty()) {{
        st.stack_locals.back() = locals_json;
    }}
    if (!st.stack_heaps.empty()) {{
        st.stack_heaps.back() = frame_heap;
    }}

    HeapMap merged_heap;
    for (const auto& hm : st.stack_heaps) {{
        for (const auto& kv : hm) {{
            merged_heap[kv.first] = kv.second;
        }}
    }}
    std::string heap_json;
    bool first_h = true;
    for (const auto& kv : merged_heap) {{
        if (!first_h) heap_json += ",";
        first_h = false;
        heap_json += "\\"" + kv.first + "\\":" + kv.second;
    }}

    std::string stack_arr = "[";
    for (std::size_t i = 0; i < st.call_stack.size(); ++i) {{
        if (i > 0) stack_arr += ",";
        stack_arr += "{{\\"fn\\":" + json_escape(st.call_stack[i]) + ",\\"locals\\":" + st.stack_locals[i] + "}}";
    }}
    stack_arr += "]";
    std::string out_str = read_stdout_so_far();
    if (st.trace_fp) {{
        std::fprintf(
            st.trace_fp,
            "{{\\"step\\":%d,\\"line\\":%d,\\"stdout\\":%s,\\"stack\\":%s,\\"heap\\":{{%s}}}}\\n",
            st.step++,
            line,
            json_escape(out_str).c_str(),
            stack_arr.c_str(),
            heap_json.c_str()
        );
        std::fflush(st.trace_fp);
    }}
}}

}} // namespace __dsa
"""


def collect_function_edits(fn_node, src_bytes: bytes, line_offsets, target_file: str):
    edits = []
    fn_name = fn_node.get("name", "fn")
    params = []
    body = None
    for child in fn_node.get("inner", []):
        if child.get("kind") == "ParmVarDecl" and child.get("name"):
            params.append(child.get("name"))
        elif child.get("kind") == "CompoundStmt":
            body = child
    if not body:
        return edits

    body_range = extract_range(body)
    if not body_range:
        return edits

    edits.append((body_range[0] + 1, body_range[0] + 1, f' __dsa::ScopeGuard __dsa_sg("{fn_name}"); '))

    def emit_trace_snippet(line: int, visible_vars: list):
        clean_vars = []
        seen = set()
        for v in visible_vars:
            if v and not v.startswith("__") and v not in seen:
                seen.add(v)
                clean_vars.append(v)
        parts = []
        for v in clean_vars:
            parts.append(f'__l += "\\"{v}\\":" + __dsa::dsa_val({v}, __h, __im, __cnt) + ",";')
        body_str = " ".join(parts)
        return (
            f' {{ __dsa::HeapMap __h; __dsa::IdMap __im; int __cnt = 0; std::string __l = "{{"; '
            f'{body_str} if (__l.back() == \',\') __l.pop_back(); __l += "}}"; '
            f'__dsa::emit_frame({line}, __l, __h); }}'
        )

    def handle_stmt_as_block(stmt, visible_vars):
        if not isinstance(stmt, dict):
            return
        if stmt.get("kind") == "CompoundStmt":
            walk_compound(stmt, list(visible_vars))
            return
        r = extract_range(stmt)
        if not r:
            return
        line = offset_to_line(r[0], line_offsets)
        stmt_end = advance_past_semicolon(r[1], src_bytes)
        edits.append((r[0], r[0], "{"))
        if stmt.get("kind") in ("ReturnStmt", "BreakStmt", "ContinueStmt"):
            edits.append((r[0], r[0], emit_trace_snippet(line, visible_vars)))
        else:
            edits.append((stmt_end, stmt_end, emit_trace_snippet(line, visible_vars)))
        edits.append((stmt_end, stmt_end, "}"))

    def walk_compound(compound_node, visible_vars):
        scope_vars = list(visible_vars)
        for stmt in compound_node.get("inner", []):
            if not isinstance(stmt, dict):
                continue
            kind = stmt.get("kind")
            r = extract_range(stmt)
            if not r:
                continue
            line = offset_to_line(r[0], line_offsets)

            if kind == "DeclStmt":
                for d in stmt.get("inner", []):
                    if d.get("kind") == "VarDecl" and d.get("name"):
                        scope_vars.append(d.get("name"))
                stmt_end = advance_past_semicolon(r[1], src_bytes)
                edits.append((stmt_end, stmt_end, emit_trace_snippet(line, scope_vars)))
            elif kind == "CompoundStmt":
                walk_compound(stmt, scope_vars)
            elif kind == "IfStmt":
                edits.append((r[0], r[0], emit_trace_snippet(line, scope_vars)))
                inner = [c for c in stmt.get("inner", []) if isinstance(c, dict)]
                has_else = stmt.get("hasElse", False)
                if has_else and len(inner) >= 2:
                    handle_stmt_as_block(inner[-2], scope_vars)
                    handle_stmt_as_block(inner[-1], scope_vars)
                elif len(inner) >= 1:
                    handle_stmt_as_block(inner[-1], scope_vars)
            elif kind in ("ForStmt", "WhileStmt", "DoStmt", "CXXForRangeStmt"):
                loop_vars = list(scope_vars)
                if kind in ("ForStmt", "CXXForRangeStmt"):
                    for c in stmt.get("inner", []):
                        if isinstance(c, dict) and c.get("kind") == "DeclStmt":
                            for d in c.get("inner", []):
                                if d.get("kind") == "VarDecl" and d.get("name"):
                                    loop_vars.append(d.get("name"))
                edits.append((r[0], r[0], emit_trace_snippet(line, scope_vars)))
                inner = [c for c in stmt.get("inner", []) if isinstance(c, dict)]
                if inner:
                    body_stmt = inner[-1] if kind != "DoStmt" else inner[0]
                    if body_stmt.get("kind") == "CompoundStmt":
                        br = extract_range(body_stmt)
                        if br:
                            edits.append((br[0] + 1, br[0] + 1, emit_trace_snippet(line, loop_vars)))
                        walk_compound(body_stmt, loop_vars)
                    else:
                        br = extract_range(body_stmt)
                        if br:
                            b_end = advance_past_semicolon(br[1], src_bytes)
                            b_line = offset_to_line(br[0], line_offsets)
                            edits.append((br[0], br[0], "{" + emit_trace_snippet(line, loop_vars)))
                            if body_stmt.get("kind") in ("ReturnStmt", "BreakStmt", "ContinueStmt"):
                                edits.append((b_end, b_end, "}"))
                            else:
                                edits.append((b_end, b_end, emit_trace_snippet(b_line, loop_vars) + "}"))
            elif kind in ("ReturnStmt", "BreakStmt", "ContinueStmt"):
                edits.append((r[0], r[0], emit_trace_snippet(line, scope_vars)))
            else:
                stmt_end = advance_past_semicolon(r[1], src_bytes)
                edits.append((stmt_end, stmt_end, emit_trace_snippet(line, scope_vars)))

    walk_compound(body, params)
    inner_stmts = [s for s in body.get("inner", []) if isinstance(s, dict)]
    if fn_name == "main" and (not inner_stmts or inner_stmts[-1].get("kind") != "ReturnStmt"):
        end_line = offset_to_line(body_range[1], line_offsets)
        final_vars = list(params)
        for s in inner_stmts:
            if s.get("kind") == "DeclStmt":
                for d in s.get("inner", []):
                    if d.get("kind") == "VarDecl" and d.get("name"):
                        final_vars.append(d.get("name"))
        edits.append((body_range[1] - 1, body_range[1] - 1, emit_trace_snippet(end_line, final_vars)))
    return edits


def apply_edits(src_bytes: bytes, edits):
    grouped = {}
    for start, end, text in edits:
        grouped.setdefault((start, end), []).append(text)
    result = bytearray(src_bytes)
    for (start, end) in sorted(grouped.keys(), reverse=True):
        combined = "".join(grouped[(start, end)]).encode("utf-8")
        result[start:end] = combined
    return result.decode("utf-8")


def build_leetcode_prelude(uncommented_code: str) -> tuple[str, bool, bool]:
    has_tree = bool(re.search(r"\b(?:struct|class)\s+TreeNode\b", uncommented_code))
    has_list = bool(re.search(r"\b(?:struct|class)\s+ListNode\b", uncommented_code))

    tree_def = "" if has_tree else """
struct TreeNode {
    int val;
    TreeNode *left;
    TreeNode *right;
    TreeNode() : val(0), left(nullptr), right(nullptr) {}
    TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}
    TreeNode(int x, TreeNode *left, TreeNode *right) : val(x), left(left), right(right) {}
};
"""
    list_def = "" if has_list else """
struct ListNode {
    int val;
    ListNode *next;
    ListNode() : val(0), next(nullptr) {}
    ListNode(int x) : val(x), next(nullptr) {}
    ListNode(int x, ListNode *next) : val(x), next(next) {}
};
"""

    prelude = f"""
#ifndef __DSA_STDLIB_PCH
#include <iostream>
#include <sstream>
#include <array>
#include <vector>
#include <deque>
#include <list>
#include <forward_list>
#include <string>
#include <algorithm>
#include <unordered_map>
#include <unordered_set>
#include <map>
#include <set>
#include <queue>
#include <stack>
#include <bitset>
#include <tuple>
#include <functional>
#include <iterator>
#include <cmath>
#include <climits>
#include <numeric>
#endif
using namespace std;
{tree_def}
{list_def}
"""
    return prelude, (not has_tree), (not has_list)


def _collect_called_method_names(node, out: set):
    if isinstance(node, list):
        for item in node:
            _collect_called_method_names(item, out)
        return
    if not isinstance(node, dict):
        return
    if node.get("kind") == "MemberExpr":
        name = node.get("name")
        if name:
            out.add(name)
        ref = node.get("referencedDecl")
        if isinstance(ref, dict) and ref.get("name"):
            out.add(ref["name"])
    for v in node.values():
        if isinstance(v, (dict, list)):
            _collect_called_method_names(v, out)


def find_solution_method(ast_root, src_path: str):
    current_file = src_path
    for node in ast_root.get("inner", []):
        if not isinstance(node, dict):
            continue
        loc_file = node.get("loc", {}).get("file") or node.get("range", {}).get("begin", {}).get("file")
        if loc_file:
            current_file = loc_file
        if os.path.basename(current_file) != os.path.basename(src_path):
            continue
        if node.get("kind") == "CXXRecordDecl" and node.get("name") == "Solution":
            candidates = []
            called_names = set()
            is_public = False
            for member in node.get("inner", []):
                if not isinstance(member, dict):
                    continue
                if member.get("kind") == "AccessSpecDecl":
                    is_public = member.get("access") == "public"
                    continue
                if member.get("kind") == "CXXMethodDecl":
                    _collect_called_method_names(member.get("inner", []), called_names)
                    if not is_public:
                        continue
                    mname = member.get("name", "")
                    if not mname or mname.startswith("~") or mname == "Solution":
                        continue
                    params = []
                    for c in member.get("inner", []):
                        if c.get("kind") == "ParmVarDecl":
                            pname = c.get("name") or f"arg{len(params)}"
                            ptype = c.get("type", {}).get("qualType", "")
                            params.append((pname, ptype))
                    ret_type = member.get("type", {}).get("qualType", "").split("(")[0].strip()
                    candidates.append((mname, params, ret_type))
            if not candidates:
                return None
            if len(candidates) == 1:
                return candidates[0]

            def entry_score(cand):
                mname, params, _ret = cand
                is_called = mname in called_names
                looks_helper = bool(
                    re.match(r"^(?:helper|dfs|bfs|backtrack|recurse|compute|calc|check|partition|merge)", mname, re.I)
                )
                has_container_param = any(
                    k in pt for _, pt in params for k in ("vector", "TreeNode", "ListNode", "string")
                )
                return (
                    1 if not is_called else 0,
                    1 if not looks_helper else 0,
                    1 if has_container_param else 0,
                )

            return max(candidates, key=entry_score)
    return None


def _split_top_level_assigns(line: str) -> list:
    parts = []
    bracket = brace = paren = 0
    quote = None
    start = 0
    for i, ch in enumerate(line):
        if quote:
            if ch == quote and (i == 0 or line[i - 1] != "\\"):
                quote = None
            continue
        if ch in ('"', "'"):
            quote = ch
            continue
        if ch == "[":
            bracket += 1
        elif ch == "]" and bracket > 0:
            bracket -= 1
        elif ch == "{":
            brace += 1
        elif ch == "}" and brace > 0:
            brace -= 1
        elif ch == "(":
            paren += 1
        elif ch == ")" and paren > 0:
            paren -= 1
        elif ch == "," and bracket == 0 and brace == 0 and paren == 0:
            rest = line[i + 1:].strip()
            if re.match(r"^[A-Za-z_][A-Za-z0-9_]*\s*=", rest):
                piece = line[start:i].strip()
                if piece:
                    parts.append(piece)
                start = i + 1
    tail = line[start:].strip()
    if tail:
        parts.append(tail)
    return parts


def parse_stdin_lines(stdin_text: str):
    out = []
    for raw_ln in (stdin_text or "").splitlines():
        ln = raw_ln.strip()
        if not ln:
            continue
        ln = re.sub(r"^Input\s*:\s*", "", ln, flags=re.I).strip()
        if not ln:
            continue
        chunks = _split_top_level_assigns(ln) if re.match(r"^[A-Za-z_][A-Za-z0-9_]*\s*=", ln) else [ln]
        for ch in chunks:
            m = re.match(r"^[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.+)$", ch)
            cleaned = (m.group(1) if m else ch).strip()
            if cleaned:
                out.append(cleaned)
    return out


def build_leetcode_arg_cpp(idx: int, pname: str, ptype: str, stdin_lines: list, cycle_pos: int = -1):
    raw = stdin_lines[idx] if idx < len(stdin_lines) else None
    t = ptype.replace("const ", "").replace("&", "").strip()
    var = f"__arg_{idx}"

    if "TreeNode" in t and "*" in t:
        # Parse level-order JSON like [3,9,20,null,null,15,7]
        vals = None
        if raw:
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    vals = parsed
            except Exception:
                vals = None
        if vals is None:
            vals = [3, 9, 20, None, None, 15, 7]
        arr_items = ", ".join("INT_MIN" if v is None else str(int(v)) for v in vals)
        code = f"""
    std::vector<int> __tvals_{idx} = {{{arr_items}}};
    TreeNode* tree = nullptr;
    if (!__tvals_{idx}.empty() && __tvals_{idx}[0] != INT_MIN) {{
        tree = new TreeNode(__tvals_{idx}[0]);
        std::queue<TreeNode*> __q;
        __q.push(tree);
        std::size_t __ti = 1;
        while (!__q.empty() && __ti < __tvals_{idx}.size()) {{
            TreeNode* __cur = __q.front();
            __q.pop();
            if (__ti < __tvals_{idx}.size() && __tvals_{idx}[__ti] != INT_MIN) {{
                __cur->left = new TreeNode(__tvals_{idx}[__ti]);
                __q.push(__cur->left);
            }}
            __ti++;
            if (__ti < __tvals_{idx}.size() && __tvals_{idx}[__ti] != INT_MIN) {{
                __cur->right = new TreeNode(__tvals_{idx}[__ti]);
                __q.push(__cur->right);
            }}
            __ti++;
        }}
    }}
    TreeNode* {var} = tree;
"""
        return code, var, "tree"

    if "ListNode" in t and "*" in t:
        vals = None
        if raw:
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    vals = parsed
            except Exception:
                vals = None
        if vals is None:
            vals = [10, 20, 30, 40, 50]
        arr_items = ", ".join(str(int(v)) for v in vals)
        cycle_link = ""
        if idx == 0 and cycle_pos >= 0:
            cycle_link = (
                f"    if (__ltail_{idx} && {cycle_pos} < (int)__lnodes_{idx}.size()) "
                f"__ltail_{idx}->next = __lnodes_{idx}[{cycle_pos}];\n"
            )
        code = f"""
    std::vector<int> __lvals_{idx} = {{{arr_items}}};
    ListNode* listHead = nullptr;
    ListNode* __ltail_{idx} = nullptr;
    std::vector<ListNode*> __lnodes_{idx};
    for (int __lv : __lvals_{idx}) {{
        ListNode* __ln = new ListNode(__lv);
        __lnodes_{idx}.push_back(__ln);
        if (!listHead) {{ listHead = __ln; __ltail_{idx} = __ln; }}
        else {{ __ltail_{idx}->next = __ln; __ltail_{idx} = __ln; }}
    }}
{cycle_link}    ListNode* {var} = listHead;
"""
        return code, var, "listHead"

    if "vector<vector<char>>" in t:
        mat = [["1", "1", "0"], ["1", "0", "0"], ["0", "0", "1"]]
        if raw:
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    mat = parsed
            except Exception:
                pass
        rows = ", ".join("{" + ", ".join(repr(str(x)[0] if str(x) else "0") for x in row) + "}" for row in mat)
        return f"    std::vector<std::vector<char>> {var} = {{{rows}}};\n", var, var

    if "vector<char>" in t:
        arr = ["h", "e", "l", "l", "o"]
        if raw:
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    arr = [str(x)[0] if str(x) else "a" for x in parsed]
            except Exception:
                pass
        items = ", ".join(f"'{c}'" for c in arr)
        return f"    std::vector<char> {var} = {{{items}}};\n", var, var

    if "vector<vector<int>>" in t:
        mat = [[0, 1], [0, 2], [1, 3], [2, 3]]
        if raw:
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    mat = parsed
            except Exception:
                pass
        rows = ", ".join("{" + ", ".join(str(int(x)) for x in row) + "}" for row in mat)
        return f"    std::vector<std::vector<int>> {var} = {{{rows}}};\n", var, var

    if "vector<int>" in t:
        arr = [2, 7, 11, 15]
        if raw:
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    arr = parsed
            except Exception:
                pass
        items = ", ".join(str(int(x)) for x in arr)
        return f"    std::vector<int> {var} = {{{items}}};\n", var, var

    if "vector<string>" in t or "vector<std::string>" in t or "vector<std::basic_string" in t:
        arr = ["flower", "flow", "flight"]
        if raw:
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    arr = [str(x) for x in parsed]
            except Exception:
                pass
        items = ", ".join(json.dumps(s) for s in arr)
        return f"    std::vector<std::string> {var} = {{{items}}};\n", var, var

    if t == "string" or t == "std::string":
        val = "abcabcbb"
        if raw:
            try:
                val = str(json.loads(raw)) if raw.startswith('"') else raw
            except Exception:
                val = raw
        return f"    std::string {var} = {json.dumps(val)};\n", var, var

    if t == "bool":
        val = "true" if (raw and raw.lower() == "true") else "false"
        return f"    bool {var} = {val};\n", var, var

    if t in ("double", "float"):
        val = raw if raw else "0.0"
        return f"    {t} {var} = {val};\n", var, var

    # Default integer/scalar
    default_int = "9" if "target" in pname.lower() else "5"
    val = raw if raw else default_int
    return f"    int {var} = {val};\n", var, var


def build_leetcode_main(method_info, stdin_text: str) -> str:
    mname, params, ret_type = method_info
    stdin_lines = parse_stdin_lines(stdin_text)
    cycle_pos = -1
    if len(stdin_lines) > len(params) and re.match(r"^-?\d+$", stdin_lines[len(params)]):
        cycle_pos = int(stdin_lines[len(params)])

    setup_parts = []
    call_args = []
    watch_vars = []
    for i, (pname, ptype) in enumerate(params):
        setup, arg_var, watch = build_leetcode_arg_cpp(i, pname, ptype, stdin_lines, cycle_pos if i == 0 else -1)
        setup_parts.append(setup)
        call_args.append(arg_var)
        watch_vars.append((watch, arg_var))

    args_str = ", ".join(call_args)
    setup_code = "".join(setup_parts)

    watch_emit = ""
    for wname, wvar in watch_vars:
        watch_emit += f'__l += "\\"{wname}\\":" + __dsa::dsa_val({wvar}, __h, __im, __cnt) + ","; '

    post_watch_emit = watch_emit

    if ret_type == "void":
        call_stmt = f"    __sol.{mname}({args_str});\n"
    elif "ListNode" in ret_type:
        call_stmt = f"""    auto __result = __sol.{mname}({args_str});
    {{
        std::cout << "Output: [";
        std::unordered_set<const void*> __seen_out;
        const ListNode* __p = __result;
        bool __first = true;
        int __lim = 0;
        while (__p && __lim < 50) {{
            if (__seen_out.count(__p)) {{
                std::cout << (__first ? "" : ", ") << "<cycle>";
                break;
            }}
            __seen_out.insert(__p);
            std::cout << (__first ? "" : ", ") << __p->val;
            __first = false;
            __p = __p->next;
            __lim++;
        }}
        std::cout << "]\\n";
    }}
"""
        post_watch_emit = f'__l += "\\"result\\":" + __dsa::dsa_val(__result, __h, __im, __cnt) + ","; ' + watch_emit
    elif "TreeNode" in ret_type:
        call_stmt = f"""    auto __result = __sol.{mname}({args_str});
    {{
        std::cout << "Output: [";
        std::vector<std::string> __tvals_out;
        std::queue<const TreeNode*> __tq;
        if (__result) __tq.push(__result);
        while (!__tq.empty() && __tvals_out.size() < 64) {{
            const TreeNode* __cur = __tq.front();
            __tq.pop();
            if (!__cur) {{
                __tvals_out.push_back("null");
            }} else {{
                __tvals_out.push_back(std::to_string(__cur->val));
                __tq.push(__cur->left);
                __tq.push(__cur->right);
            }}
        }}
        while (!__tvals_out.empty() && __tvals_out.back() == "null") __tvals_out.pop_back();
        for (std::size_t __ti = 0; __ti < __tvals_out.size(); ++__ti) {{
            if (__ti > 0) std::cout << ", ";
            std::cout << __tvals_out[__ti];
        }}
        std::cout << "]\\n";
    }}
"""
        post_watch_emit = f'__l += "\\"result\\":" + __dsa::dsa_val(__result, __h, __im, __cnt) + ","; ' + watch_emit
    else:
        call_stmt = f'    auto __result = __sol.{mname}({args_str});\n    std::cout << "Output: " << __dsa::dsa_format_output(__result, __h_out, __im_out, __cnt_out) << "\\n";\n'

    return f"""
int main() {{
    __dsa::ScopeGuard __dsa_sg("main");
{setup_code}
    {{
        __dsa::HeapMap __h; __dsa::IdMap __im; int __cnt = 0; std::string __l = "{{";
        {watch_emit}
        if (__l.back() == ',') __l.pop_back();
        __l += "}}";
        __dsa::emit_frame(1, __l, __h);
    }}
    Solution __sol;
    __dsa::HeapMap __h_out; __dsa::IdMap __im_out; int __cnt_out = 0; (void)__h_out; (void)__im_out; (void)__cnt_out;
{call_stmt}
    {{
        __dsa::HeapMap __h; __dsa::IdMap __im; int __cnt = 0; std::string __l = "{{";
        {post_watch_emit}
        if (__l.back() == ',') __l.pop_back();
        __l += "}}";
        __dsa::emit_frame(1, __l, __h);
    }}
    return 0;
}}
"""


def main():
    if "--precompile" in sys.argv[1:]:
        pch = ensure_cpp_pch()
        print(json.dumps({"ok": pch is not None, "pch": pch}))
        return

    payload = json.loads(sys.stdin.read())
    lang = payload.get("language", "cpp")
    code = payload.get("code", "")
    stdin_text = payload.get("stdin", "")
    max_steps = int(payload.get("maxSteps", 1200))

    uncommented = strip_comments(code)
    has_main = bool(re.search(r"\bint\s+main\s*\(", uncommented))
    is_leetcode_cpp = (lang == "cpp") and (not has_main)

    with tempfile.TemporaryDirectory() as tmpdir:
        ext = "c" if lang == "c" else "cpp"
        src_path = os.path.join(tmpdir, f"user.{ext}")
        with open(src_path, "w", encoding="utf-8") as f:
            f.write(code)

        prelude_path = None
        need_tree_rt = False
        need_list_rt = False
        if is_leetcode_cpp:
            prelude_text, need_tree_rt, need_list_rt = build_leetcode_prelude(uncommented)
            prelude_path = os.path.join(tmpdir, "leetcode_prelude.hpp")
            with open(prelude_path, "w", encoding="utf-8") as f:
                f.write(prelude_text)

        pch_path = ensure_cpp_pch() if lang == "cpp" else None

        if lang == "c":
            ast_cmd = ["clang", "-Xclang", "-ast-dump=json", "-fsyntax-only", src_path]
        else:
            ast_cmd = ["clang++", "-std=c++17", "-O0", "-w"]
            if pch_path:
                ast_cmd.extend(["-include-pch", pch_path])
            if prelude_path:
                ast_cmd.extend(["-include", prelude_path])
            ast_cmd.extend(["-Xclang", "-ast-dump=json", "-fsyntax-only", src_path])

        ast_proc = subprocess.run(ast_cmd, capture_output=True, text=True, timeout=30)
        if ast_proc.returncode != 0 and pch_path and (
            "AST file" in ast_proc.stderr or "precompiled header" in ast_proc.stderr or "PCH" in ast_proc.stderr
        ):
            try:
                os.remove(pch_path)
            except OSError:
                pass
            pch_path = None
            fallback_cmd = ["clang++", "-std=c++17", "-O0", "-w"]
            if prelude_path:
                fallback_cmd.extend(["-include", prelude_path])
            fallback_cmd.extend(["-Xclang", "-ast-dump=json", "-fsyntax-only", src_path])
            ast_proc = subprocess.run(fallback_cmd, capture_output=True, text=True, timeout=30)
        if ast_proc.returncode != 0:
            print(json.dumps({
                "language": lang,
                "status": "error",
                "truncatedReason": None,
                "error": ast_proc.stderr.strip() or "Compilation syntax error",
                "frames": [],
            }))
            return

        ast = json.loads(ast_proc.stdout)
        records = collect_records(ast, src_path, code)
        src_bytes = code.encode("utf-8")
        line_offsets = get_line_offsets(code)

        all_edits = []
        for name, fields, end_off in records:
            semi_idx = src_bytes.find(b";", end_off)
            insert_off = semi_idx + 1 if semi_idx != -1 else end_off
            all_edits.append((insert_off, insert_off, build_struct_serializer(name, fields)))

        current_file = src_path
        for node in ast.get("inner", []):
            if not isinstance(node, dict):
                continue
            loc_file = node.get("loc", {}).get("file") or node.get("range", {}).get("begin", {}).get("file")
            if loc_file:
                current_file = loc_file
            if os.path.basename(current_file) != os.path.basename(src_path):
                continue
            if node.get("kind") in ("FunctionDecl", "CXXMethodDecl") and is_user_node(node, src_path):
                all_edits.extend(collect_function_edits(node, src_bytes, line_offsets, src_path))
            elif node.get("kind") == "CXXRecordDecl" and is_user_node(node, src_path):
                for inner in node.get("inner", []):
                    if isinstance(inner, dict) and inner.get("kind") == "CXXMethodDecl":
                        all_edits.extend(collect_function_edits(inner, src_bytes, line_offsets, src_path))

        instrumented_body = apply_edits(src_bytes, all_edits)
        trace_path = os.path.join(tmpdir, "trace.jsonl")
        stdout_path = os.path.join(tmpdir, "stdout.txt")
        rt_header = build_cpp_runtime_header(trace_path, stdout_path, max_steps)

        rt_path = os.path.join(tmpdir, "dsa_rt.hpp")
        with open(rt_path, "w", encoding="utf-8") as f:
            f.write(rt_header)

        extra_struct_rt = ""
        if need_tree_rt:
            extra_struct_rt += build_struct_serializer("TreeNode", [("val", "int"), ("left", "TreeNode *"), ("right", "TreeNode *")])
        if need_list_rt:
            extra_struct_rt += build_struct_serializer("ListNode", [("val", "int"), ("next", "ListNode *")])

        prelude_inc = f'#include "{prelude_path}"\n' if prelude_path else ""

        leetcode_main = ""
        if is_leetcode_cpp:
            sol_method = find_solution_method(ast, src_path)
            if not sol_method:
                print(json.dumps({
                    "language": lang,
                    "status": "error",
                    "truncatedReason": None,
                    "error": "No main() function or public Solution method found.",
                    "frames": [],
                }))
                return
            leetcode_main = build_leetcode_main(sol_method, stdin_text)

        c_compat = ""
        if lang == "c":
            c_compat = (
                "namespace __dsa { struct AllocProxy { void* p; "
                "template<typename T> operator T*() const { return static_cast<T*>(p); } "
                "explicit operator bool() const { return p != nullptr; } }; }\n"
                "#define malloc(sz) __dsa::AllocProxy{std::malloc(sz)}\n"
                "#define calloc(n, sz) __dsa::AllocProxy{std::calloc((n), (sz))}\n"
                "#define realloc(ptr, sz) __dsa::AllocProxy{std::realloc((ptr), (sz))}\n"
            )

        final_cpp = f'{prelude_inc}#include "{rt_path}"\n{extra_struct_rt}\n{c_compat}{instrumented_body}\n{leetcode_main}\n'
        final_src_path = os.path.join(tmpdir, "instrumented.cpp")
        with open(final_src_path, "w", encoding="utf-8") as f:
            f.write(final_cpp)

        exe_path = os.path.join(tmpdir, "runner")
        comp_cmd = ["clang++", "-std=c++17", "-O0", "-w"]
        if pch_path:
            comp_cmd.extend(["-include-pch", pch_path])
        comp_cmd.extend([final_src_path, "-o", exe_path])
        comp_proc = subprocess.run(
            comp_cmd,
            capture_output=True,
            text=True,
            timeout=30,
        )
        if comp_proc.returncode != 0:
            print(json.dumps({
                "language": lang,
                "status": "error",
                "truncatedReason": None,
                "error": comp_proc.stderr.strip() or "Failed to compile instrumented code",
                "frames": [],
            }))
            return

        truncated = None
        err_msg = None
        try:
            run_proc = subprocess.run(
                [exe_path],
                input="" if is_leetcode_cpp else stdin_text,
                capture_output=True,
                text=True,
                timeout=6,
            )
            if run_proc.returncode != 0 and run_proc.stderr:
                err_msg = run_proc.stderr.strip()
        except subprocess.TimeoutExpired:
            truncated = "TIMEOUT"
            err_msg = "Execution timed out (4s limit)"

        frames = []
        if os.path.exists(trace_path):
            with open(trace_path, "r", encoding="utf-8", errors="replace") as tf:
                for raw_line in tf:
                    s = raw_line.strip()
                    if not s:
                        continue
                    if s == "__DSA_MAX_STEPS__":
                        truncated = "MAX_STEPS"
                        break
                    try:
                        frames.append(json.loads(s))
                    except json.JSONDecodeError:
                        pass

        print(json.dumps({
            "language": lang,
            "status": "error" if (err_msg and not frames) else "ok",
            "truncatedReason": truncated,
            "error": err_msg,
            "frames": frames,
        }))


if __name__ == "__main__":
    main()
