import java.io.*;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

public class __DsaRt {
    public static class MaxStepsError extends RuntimeException {
        public MaxStepsError() { super("MAX_STEPS"); }
    }

    private static final int MAX_STEPS = Integer.parseInt(System.getProperty("dsa.maxSteps", "1200"));
    private static final String TRACE_FILE = System.getProperty("dsa.traceFile", "trace.jsonl");
    private static final ByteArrayOutputStream STDOUT_BUF = new ByteArrayOutputStream();
    private static final List<String> CALL_STACK = new ArrayList<>();
    private static final List<String> STACK_LOCALS = new ArrayList<>();
    private static PrintWriter TRACE_WRITER;
    private static int STEP = 0;
    private static boolean INITIALIZED = false;

    public static synchronized void init() {
        if (INITIALIZED) return;
        INITIALIZED = true;
        try {
            TRACE_WRITER = new PrintWriter(Files.newBufferedWriter(Path.of(TRACE_FILE), StandardCharsets.UTF_8));
            PrintStream origOut = System.out;
            System.setOut(new PrintStream(new OutputStream() {
                @Override
                public void write(int b) {
                    if (STDOUT_BUF.size() < 16384) STDOUT_BUF.write(b);
                    origOut.write(b);
                }
                @Override
                public void write(byte[] b, int off, int len) {
                    int cap = Math.max(0, 16384 - STDOUT_BUF.size());
                    if (cap > 0) STDOUT_BUF.write(b, off, Math.min(len, cap));
                    origOut.write(b, off, len);
                }
            }, true, StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new RuntimeException(e);
        }
    }

    public static synchronized void enter(String fn) {
        init();
        CALL_STACK.add(fn);
        STACK_LOCALS.add("{}");
    }

    public static synchronized void exit() {
        if (!CALL_STACK.isEmpty()) CALL_STACK.remove(CALL_STACK.size() - 1);
        if (!STACK_LOCALS.isEmpty()) STACK_LOCALS.remove(STACK_LOCALS.size() - 1);
    }

    public static synchronized void trace(long line, Object... kv) {
        init();
        if (STEP >= MAX_STEPS) {
            if (TRACE_WRITER != null) {
                TRACE_WRITER.println("__DSA_MAX_STEPS__");
                TRACE_WRITER.flush();
            }
            throw new MaxStepsError();
        }
        IdentityHashMap<Object, String> idMap = new IdentityHashMap<>();
        int[] counter = new int[]{0};
        StringBuilder heap = new StringBuilder();
        StringBuilder locals = new StringBuilder("{");
        for (int i = 0; i + 1 < kv.length; i += 2) {
            String key = String.valueOf(kv[i]);
            Object val = kv[i + 1];
            if (i > 0) locals.append(",");
            locals.append(jsonStr(key)).append(":").append(serializeVal(val, heap, idMap, counter));
        }
        locals.append("}");

        if (!STACK_LOCALS.isEmpty()) {
            STACK_LOCALS.set(STACK_LOCALS.size() - 1, locals.toString());
        }

        StringBuilder stackJson = new StringBuilder("[");
        for (int i = 0; i < CALL_STACK.size(); i++) {
            if (i > 0) stackJson.append(",");
            stackJson.append("{\"fn\":").append(jsonStr(CALL_STACK.get(i)))
                     .append(",\"locals\":").append(STACK_LOCALS.get(i)).append("}");
        }
        stackJson.append("]");

        String stdoutStr = STDOUT_BUF.toString(StandardCharsets.UTF_8);
        TRACE_WRITER.println(
            "{\"step\":" + (STEP++) +
            ",\"line\":" + line +
            ",\"stdout\":" + jsonStr(stdoutStr) +
            ",\"stack\":" + stackJson +
            ",\"heap\":{" + heap + "}}"
        );
        TRACE_WRITER.flush();
    }

    private static String serializeVal(
            Object val,
            StringBuilder heap,
            IdentityHashMap<Object, String> idMap,
            int[] counter
    ) {
        if (val == null) return "null";
        if (val instanceof Boolean || val instanceof Integer || val instanceof Long || val instanceof Short || val instanceof Byte) {
            return String.valueOf(val);
        }
        if (val instanceof Double d) {
            if (d.isNaN()) return "\"NaN\"";
            if (d.isInfinite()) return d > 0 ? "\"Infinity\"" : "\"-Infinity\"";
            return String.valueOf(d);
        }
        if (val instanceof Float f) {
            if (f.isNaN()) return "\"NaN\"";
            if (f.isInfinite()) return f > 0 ? "\"Infinity\"" : "\"-Infinity\"";
            return String.valueOf(f);
        }
        if (val instanceof Character || val instanceof CharSequence) {
            return jsonStr(String.valueOf(val));
        }

        String existing = idMap.get(val);
        if (existing != null) {
            return "{\"ref\":" + jsonStr(existing) + "}";
        }
        String id = "j_" + (++counter[0]);
        idMap.put(val, id);

        StringBuilder entry = new StringBuilder();
        Class<?> cls = val.getClass();

        if (cls.isArray()) {
            int len = Math.min(Array.getLength(val), 200);
            entry.append("{\"kind\":\"array\",\"items\":[");
            for (int i = 0; i < len; i++) {
                if (i > 0) entry.append(",");
                entry.append(serializeVal(Array.get(val, i), heap, idMap, counter));
            }
            entry.append("]}");
        } else if (val instanceof List<?> list) {
            entry.append("{\"kind\":\"array\",\"typeName\":").append(jsonStr(cls.getSimpleName())).append(",\"items\":[");
            int count = 0;
            for (Object item : list) {
                if (count >= 200) break;
                if (count++ > 0) entry.append(",");
                entry.append(serializeVal(item, heap, idMap, counter));
            }
            entry.append("]}");
        } else if (val instanceof Queue<?> q) {
            entry.append("{\"kind\":\"array\",\"typeName\":").append(jsonStr(cls.getSimpleName())).append(",\"items\":[");
            int count = 0;
            for (Object item : q) {
                if (count >= 200) break;
                if (count++ > 0) entry.append(",");
                entry.append(serializeVal(item, heap, idMap, counter));
            }
            entry.append("]}");
        } else if (val instanceof Set<?> set) {
            entry.append("{\"kind\":\"set\",\"typeName\":").append(jsonStr(cls.getSimpleName())).append(",\"items\":[");
            int count = 0;
            for (Object item : set) {
                if (count >= 100) break;
                if (count++ > 0) entry.append(",");
                entry.append(serializeVal(item, heap, idMap, counter));
            }
            entry.append("]}");
        } else if (val instanceof Map<?, ?> map) {
            entry.append("{\"kind\":\"map\",\"typeName\":").append(jsonStr(cls.getSimpleName())).append(",\"entries\":[");
            int count = 0;
            for (Map.Entry<?, ?> e : map.entrySet()) {
                if (count >= 100) break;
                if (count++ > 0) entry.append(",");
                entry.append("[").append(jsonStr(String.valueOf(e.getKey()))).append(",")
                     .append(serializeVal(e.getValue(), heap, idMap, counter)).append("]");
            }
            entry.append("]}");
        } else if (cls.getName().startsWith("java.") || cls.getName().startsWith("javax.")) {
            return jsonStr(String.valueOf(val));
        } else {
            entry.append("{\"kind\":\"object\",\"typeName\":").append(jsonStr(cls.getSimpleName())).append(",\"fields\":{");
            boolean first = true;
            for (Class<?> c = cls; c != null && c != Object.class; c = c.getSuperclass()) {
                for (Field f : c.getDeclaredFields()) {
                    if (Modifier.isStatic(f.getModifiers()) || f.isSynthetic()) continue;
                    try {
                        f.setAccessible(true);
                        Object fv = f.get(val);
                        if (!first) entry.append(",");
                        first = false;
                        entry.append(jsonStr(f.getName())).append(":").append(serializeVal(fv, heap, idMap, counter));
                    } catch (Exception ignored) {}
                }
            }
            entry.append("}}");
        }

        if (heap.length() > 0) heap.append(",");
        heap.append(jsonStr(id)).append(":").append(entry);
        return "{\"ref\":" + jsonStr(id) + "}";
    }

    private static String jsonStr(String s) {
        if (s == null) return "null";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\b' -> sb.append("\\b");
                case '\f' -> sb.append("\\f");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
                }
            }
        }
        sb.append("\"");
        return sb.toString();
    }
}

