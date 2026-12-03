import { describe, expect, it } from '@jest/globals';
import { compactTraceFrames } from '../../client/engine/compactTrace';
import { detectSceneForFrames } from '../../client/engine/detector';
import { executeInstrumentedJS } from '../../client/engine/jsInstrument';
import { runCCppTrace } from '../../server/runners/cCppRunner';
import { runJavaTrace } from '../../server/runners/javaRunner';
import { runPythonTraceServer } from '../../server/runners/pythonRunner';

describe('Regression Suite: Core Engine, Compaction, and Multi-Language Fixes', () => {
  it('REG-01: excludes main/<module>/<leetcode_driver> from triggering false recursion or callTree', () => {
    const code = `
function helper(x) { return x + 1; }
function main() {
  const a = helper(1);
  const b = helper(2);
  return a + b;
}
main();
`;
    const res = executeInstrumentedJS(code);
    expect(res.status).toBe('ok');
    const scenes = detectSceneForFrames(res.frames, [], code);
    expect(scenes.every((s) => s.recursion === null || s.recursion.callTree === null)).toBe(true);
    expect(scenes.every((s) => !s.recursion?.hasRecursion)).toBe(true);
  });

  it('REG-02: single-branch recursion uses Stack without Call Tree; multi-branch builds Call Tree', () => {
    const single = `
function fact(n) {
  if (n <= 1) return 1;
  const sub = fact(n - 1);
  return n * sub;
}`;
    const singleRes = executeInstrumentedJS(`${single}\nfact(5);`);
    const singleScenes = detectSceneForFrames(singleRes.frames, [], single);
    expect(singleScenes.some((s) => s.recursion?.hasRecursion)).toBe(true);
    expect(singleScenes.every((s) => s.recursion === null || !s.recursion.hasMultiBranch)).toBe(true);
    expect(singleScenes.every((s) => s.recursion === null || s.recursion.callTree === null)).toBe(true);

    const multi = `
function fib(n) {
  if (n <= 1) return n;
  const a = fib(n - 1);
  const b = fib(n - 2);
  return a + b;
}
fib(4);`;
    const multiRes = executeInstrumentedJS(multi);
    const multiScenes = detectSceneForFrames(multiRes.frames, [], multi);
    expect(
      multiScenes.some((s) => s.recursion?.hasMultiBranch === true && s.recursion.callTree !== null)
    ).toBe(true);
  });

  it('REG-03: compacts redundant steps dramatically (prevents 700+ step explosion on medium problems)', () => {
    const code = `
function bubbleSort(arr) {
  const n = arr.length;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < n - i - 1; j++) {
      if (arr[j] > arr[j + 1]) {
        const tmp = arr[j];
        arr[j] = arr[j + 1];
        arr[j + 1] = tmp;
      }
    }
  }
}
bubbleSort([9, 8, 7, 6, 5, 4, 3, 2, 1]);`;
    const res = executeInstrumentedJS(code);
    const keyFrames = compactTraceFrames(res.frames, 'key', code);
    const milestoneFrames = compactTraceFrames(res.frames, 'milestones', code);
    expect(keyFrames.length).toBeLessThan(res.frames.length);
    expect(milestoneFrames.length).toBeLessThan(keyFrames.length);
    expect(milestoneFrames.length).toBeLessThan(200);
  });

  it('REG-04: shows Call Stack building ↑ then falling ↓ continuously during recursive array search', () => {
    const code = `
function findAllHelper(arr, index, search) {
  if (index === arr.length) return 0;
  const cnt = findAllHelper(arr, index + 1, search);
  return cnt + (arr[index] === search ? 1 : 0);
}
function findAll(arr, search) {
  return findAllHelper(arr, 0, search);
}
const arr = [10, 20, 30, 20];
findAll(arr, 20);`;
    const res = executeInstrumentedJS(code);
    const compact = compactTraceFrames(res.frames, 'key', code);
    const scenes = detectSceneForFrames(compact, [], code);
    const firstBuildIdx = scenes.findIndex(
      (s) => s.recursion?.phase === 'building' && s.arrays.length > 0
    );
    const firstFallIdx = scenes.findIndex(
      (s, idx) => idx > firstBuildIdx && s.recursion?.phase === 'falling' && s.arrays.length > 0
    );
    expect(firstBuildIdx).toBeGreaterThanOrEqual(0);
    expect(firstFallIdx).toBeGreaterThan(firstBuildIdx);
  });

  it('REG-05: C++ tree maxDepth captures return 0 returningEdge when hitting null', async () => {
    const code = `
class Solution {
public:
    int maxDepth(TreeNode* root) {
        if (root == nullptr) {
            return 0;
        }
        int left = maxDepth(root->left);
        int right = maxDepth(root->right);
        return 1 + max(left, right);
    }
};`;
    const res = await runCCppTrace('cpp', code, '[3,9,20,null,null,15,7]');
    expect(res.status).toBe('ok');
    const scenes = detectSceneForFrames(res.frames, [], code);
    expect(
      scenes.some((s) => s.recursion?.callTree?.returningEdge?.label === 'return 0')
    ).toBe(true);
  }, 30000);

  it('REG-06: C++ decayed array parameter keeps exact length inside helper function', async () => {
    const code = `#include <iostream>
using namespace std;
void fillZero(int arr[], int n) {
    for (int i = 0; i < n; i++) arr[i] = 0;
}
int main() {
    int arr[] = {1, 2, 3, 4, 5};
    fillZero(arr, 5);
    return 0;
}`;
    const res = await runCCppTrace('cpp', code);
    expect(res.status).toBe('ok');
    const scenes = detectSceneForFrames(res.frames, [], code);
    const inHelper = scenes.filter((_, idx) => res.frames[idx].stack.some((sf) => sf.fn === 'fillZero'));
    expect(inHelper.length).toBeGreaterThan(0);
    expect(inHelper.every((sc) => sc.arrays.length === 1 && sc.arrays[0].values.length === 5)).toBe(true);
  }, 30000);

  it('REG-07: C malloc struct allocates valid linked list nodes', async () => {
    const code = `#include <stdio.h>
#include <stdlib.h>
typedef struct Node { int val; struct Node* next; } Node;
int main() {
    Node* a = malloc(sizeof(Node));
    Node* b = malloc(sizeof(Node));
    a->val = 10; a->next = b;
    b->val = 20; b->next = NULL;
    printf("%d->%d\\n", a->val, a->next->val);
    return 0;
}`;
    const res = await runCCppTrace('c', code);
    expect(res.status).toBe('ok');
    const scenes = detectSceneForFrames(res.frames);
    expect(scenes[scenes.length - 1].linkedLists[0].nodes.map((n) => n.value)).toEqual(['10', '20']);
  }, 30000);

  it('REG-08: Java LeetCode stdin with JSON array brackets does not break __DsaLeetCodeMain compilation', async () => {
    const code = `
class Solution {
    public int sumFirstTwo(ListNode head) {
        return head.val + head.next.val;
    }
}`;
    const res = await runJavaTrace(code, '[15,25,35]');
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Output: 40');
  }, 30000);

  it('REG-09: empty Java main(String[] args) does not suppress Math visualizer in auto mode', () => {
    const scenes = detectSceneForFrames([
      {
        step: 1,
        line: 3,
        stdout: '',
        stack: [{ fn: 'main', locals: { args: { ref: 'j1' }, n: 25, count: 5 } }],
        heap: { j1: { kind: 'array', items: [] } },
      },
    ]);
    expect(scenes[0].arrays).toHaveLength(0);
    expect(scenes[0].math).not.toBeNull();
  });

  it('REG-10: Python collections.deque serializes as Queue and detects enqueue/dequeue operations', async () => {
    const code = `
from collections import deque
buf = deque([1, 2])
buf.append(3)
buf.popleft()
`;
    const res = await runPythonTraceServer(code);
    expect(res.status).toBe('ok');
    const scenes = detectSceneForFrames(res.frames, [], code);
    expect(scenes.some((s) => s.queues.some((q) => q.op === 'enqueue'))).toBe(true);
    expect(scenes.some((s) => s.queues.some((q) => q.op === 'dequeue'))).toBe(true);
  }, 15000);

  it('REG-11: Call Stack ONLY displays for recursion and tree questions, never for iterative Math/Array helpers', async () => {
    // Iterative Math helper (reverse(123) called from main) -> Math only, NO Call Stack
    const cppReverseMath = `#include <iostream>
using namespace std;
int reverseNumFn(int x) {
    int rev = 0;
    while (x > 0) {
        int lastDigit = x % 10;
        rev = rev * 10 + lastDigit;
        x /= 10;
    }
    return rev;
}
int main() {
    cout << reverseNumFn(123) << "\\n";
    return 0;
}`;
    const mathRes = await runCCppTrace('cpp', cppReverseMath);
    expect(mathRes.status).toBe('ok');
    const mathScenes = detectSceneForFrames(mathRes.frames, [], cppReverseMath);
    expect(mathScenes.some((s) => s.math !== null)).toBe(true);
    expect(mathScenes.every((s) => s.recursion === null)).toBe(true);

    // Iterative Array helper (bubbleSort called from main) -> Array only, NO Call Stack
    const jsSort = `
function bubbleSort(arr) {
  for (let i = 0; i < arr.length - 1; i++) {
    if (arr[i] > arr[i + 1]) {
      [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
    }
  }
}
bubbleSort([3, 1, 2]);`;
    const sortRes = executeInstrumentedJS(jsSort);
    const sortScenes = detectSceneForFrames(sortRes.frames, [], jsSort);
    expect(sortScenes.some((s) => s.arrays.length > 0)).toBe(true);
    expect(sortScenes.every((s) => s.recursion === null)).toBe(true);

    // Tree helper (non-recursive searchBST called from main) -> Tree AND Call Stack shown
    const jsTreeHelper = `
class TreeNode { constructor(val, left = null, right = null) { this.val = val; this.left = left; this.right = right; } }
function searchBST(node, target) {
  while (node && node.val !== target) node = target < node.val ? node.left : node.right;
  return node;
}
const root = new TreeNode(4, new TreeNode(2), new TreeNode(7));
searchBST(root, 2);`;
    const treeRes = executeInstrumentedJS(jsTreeHelper);
    const treeScenes = detectSceneForFrames(treeRes.frames, [], jsTreeHelper);
    expect(treeScenes.some((s) => s.trees.length > 0 && s.recursion !== null)).toBe(true);
  }, 30000);

  it('REG-12: C++ LeetCode vector<int>& parameter name takes priority over __arg_0 wrapper alias for two-pointer animation', async () => {
    const code = `class Solution {
public:
    int maxArea(vector<int>& height) {
        int writer = 0;
        int reader = height.size() - 1;
        int maxArea = 0;
        while (writer < reader) {
            int minHeight = min(height[writer], height[reader]);
            int width = reader - writer;
            int area = minHeight * width;
            maxArea = max(maxArea, area);
            if (height[writer] < height[reader]) {
                writer++;
            } else {
                reader--;
            }
        }
        return maxArea;
    }
};`;
    const res = await runCCppTrace('cpp', code, '[1,8,6,2,5,4,8,3,7]');
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Output: 49');
    const scenes = detectSceneForFrames(res.frames, [], code);
    expect(
      scenes.some(
        (s) =>
          s.arrays.some(
            (a) =>
              a.name === 'height' &&
              a.pointers.some((p) => p.name === 'writer') &&
              a.pointers.some((p) => p.name === 'reader') &&
              a.comparePair !== null
          ) && s.recursion === null
      )
    ).toBe(true);
  }, 30000);

  it('REG-13: C++ LeetCode Solution picks main entry method (evalRPN) even when helper (computeIt) is declared above it', async () => {
    const code = `class Solution {
public:
    int computeIt(int first, int second, string op){
        if(op == "+") return first + second;
        if(op == "-") return first - second;
        if(op == "*") return first * second;
        if(op == "/") return first / second;
        return 0;
    }

    int evalRPN(vector<string>& tokens) {
        stack<int> stack;
        for(string token : tokens){
            if(token == "+" || token == "-" || token == "*" || token == "/"){
                int second = stack.top();
                stack.pop();
                int first = stack.top();
                stack.pop();
                int result = computeIt(first, second, token);
                stack.push(result);
            } else {
                stack.push(stoi(token));
            }
        }
        return stack.top();
    }
};`;
    const res = await runCCppTrace('cpp', code, '["2","1","+","3","*"]');
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Output: 9');
    const scenes = detectSceneForFrames(res.frames, [], code);
    expect(scenes.some((s) => s.stacks.some((st) => st.op === 'push'))).toBe(true);
    expect(scenes.some((s) => s.stacks.some((st) => st.op === 'pop'))).toBe(true);
    expect(scenes.every((s) => s.recursion === null)).toBe(true);
  }, 30000);

  it('REG-14: C++ string-backed Stack & String char-tape scanning (backspaceCompare) animates sb Stack and str String', async () => {
    const code = `class Solution {
public:
    bool backspaceCompare(string s, string t) {
        return removeBackSpace(s) == removeBackSpace(t);
    }

    string removeBackSpace(string str){
        string sb = "";
        for(char ch : str){
            if(ch != '#'){
                sb.push_back(ch);
            } else if(sb.length() > 0){
                sb.pop_back();
            }
        }
        return sb;
    }
};`;
    const res = await runCCppTrace('cpp', code, 'ab#c\nad#c');
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Output: true');
    const scenes = detectSceneForFrames(res.frames, [], code);
    expect(scenes.some((s) => s.stacks.some((st) => st.name === 'sb' && st.op === 'push'))).toBe(true);
    expect(scenes.some((s) => s.stacks.some((st) => st.name === 'sb' && st.op === 'pop'))).toBe(true);
    expect(
      scenes.some((s) =>
        s.strings.some(
          (st) =>
            st.name === 'str' &&
            st.chars.join('') === 'ab#c' &&
            st.pointers.some((p) => p.name === 'ch' && p.index === 2)
        )
      )
    ).toBe(true);
  }, 30000);

  it('REG-15: C++ LeetCode reverseList outputs [5, 4, 3, 2, 1] (not pointer ref) and final frame renders full reversed list', async () => {
    const code = `class Solution {
public:
    ListNode* reverseList(ListNode* head) {
        ListNode* prev = nullptr;
        ListNode* curr = head;
        while (curr != nullptr) {
            ListNode* nxt = curr->next;
            curr->next = prev;
            prev = curr;
            curr = nxt;
        }
        return prev;
    }
};`;
    const res = await runCCppTrace('cpp', code, '[1,2,3,4,5]');
    expect(res.status).toBe('ok');
    const finalStdout = res.frames[res.frames.length - 1].stdout;
    expect(finalStdout).toContain('Output: [5, 4, 3, 2, 1]');
    expect(finalStdout).not.toContain('"ref":');
    const scenes = detectSceneForFrames(res.frames, [], code);
    const finalScene = scenes[scenes.length - 1];
    expect(finalScene.linkedLists.length).toBeGreaterThanOrEqual(1);
    const revValues = finalScene.linkedLists[0].nodes.map((n) => n.value);
    expect(revValues).toEqual(['5', '4', '3', '2', '1']);
  }, 30000);

  it('REG-16: C++ LeetCode levelOrder returning vector<vector<int>> compiles, outputs [[3], [9, 20], [15, 7]], and animates Tree + Queue', async () => {
    const code = `/**
 * Definition for a binary tree node.
 * struct TreeNode {
 *     int val;
 *     TreeNode *left;
 *     TreeNode *right;
 *     TreeNode() : val(0), left(nullptr), right(nullptr) {}
 *     TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}
 *     TreeNode(int x, TreeNode *left, TreeNode *right) : val(x), left(left), right(right) {}
 * };
 */
class Solution {
public:
    vector<vector<int>> levelOrder(TreeNode* root) {
        vector<vector<int>> bigList;
        if (root == nullptr) {
            return bigList;
        }
        queue<TreeNode*> q;
        q.push(root);
        while (!q.empty()) {
            int queueSize = q.size();
            vector<int> smallList;
            for (int i = 0; i < queueSize; i++) {
                TreeNode* node = q.front();
                q.pop();
                smallList.push_back(node->val);
                if (node->left != nullptr) {
                    q.push(node->left);
                }
                if (node->right != nullptr) {
                    q.push(node->right);
                }
            }
            bigList.push_back(smallList);
        }
        return bigList;
    }
};`;
    const res = await runCCppTrace('cpp', code, '[3,9,20,null,null,15,7]');
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Output: [[3], [9, 20], [15, 7]]');
    const scenes = detectSceneForFrames(res.frames, [], code);
    expect(scenes.some((s) => s.trees.length > 0)).toBe(true);
    const qScenes = scenes.filter((s) => s.queues.some((q) => q.name === 'q' && q.items.length > 0));
    expect(qScenes.length).toBeGreaterThan(0);
    // Queue of TreeNode* must display actual node values (9, 20), never raw hex memory addresses
    const allQItems = qScenes.flatMap((s) => s.queues.find((q) => q.name === 'q')?.items ?? []).map(String);
    expect(allQItems).toContain('9');
    expect(allQItems).toContain('20');
    expect(allQItems.some((item) => /^0x[0-9a-f]+$/i.test(item))).toBe(false);
  }, 30000);

  it('REG-17: C++ LeetCode dailyTemperatures with deque<int> stack compiles generically, outputs [1, 1, 4, 2, 1, 1, 0, 0], and supports exotic containers', async () => {
    const code = `class Solution {
public:
    vector<int> dailyTemperatures(vector<int>& temperatures) {
        int tempSize = temperatures.size();
        vector<int> result(tempSize, 0);
        deque<int> stack;

        for(int day = 0; day < tempSize; day++){
            while(!stack.empty() &&
            temperatures[day] > temperatures[stack.front()]){
                int currentDay = day;
                int prevDay = stack.front();
                int diff = currentDay - prevDay;
                result[prevDay] = diff;
                stack.pop_front();
            }
            stack.push_front(day);
        }
        return result;
    }
};`;
    const res = await runCCppTrace('cpp', code, '[73,74,75,71,69,72,76,73]');
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Output: [1, 1, 4, 2, 1, 1, 0, 0]');
    const scenes = detectSceneForFrames(res.frames, [], code);
    expect(scenes.some((s) => s.stacks.some((st) => st.name === 'stack' && st.op === 'push'))).toBe(true);
    expect(scenes.some((s) => s.arrays.some((a) => a.name === 'result'))).toBe(true);

    // Verify generic fallback across priority_queue, list, array, forward_list, bitset, and lambdas
    const genericCode = `#include <iostream>
using namespace std;
int main() {
    priority_queue<int> pq;
    pq.push(3); pq.push(1); pq.push(5);
    list<int> lst = {10, 20};
    array<int, 3> fixedArr = {1, 2, 3};
    forward_list<int> fl = {7, 8};
    bitset<4> bits("1010");
    auto add = [](int a, int b) { return a + b; };
    cout << "sum=" << add(pq.top(), fixedArr[0]) << endl;
    return 0;
}`;
    const genRes = await runCCppTrace('cpp', genericCode, '');
    expect(genRes.status).toBe('ok');
    expect(genRes.frames[genRes.frames.length - 1].stdout).toContain('sum=6');
  }, 30000);

  it('REG-18: Python typed LeetCode (List[int], Optional[TreeNode], helper-before-entry) runs without List[int]->int crash or hex addresses', async () => {
    const pyLevelOrder = `class Solution:
    def bfs(self, node):
        pass
    def levelOrder(self, root: Optional[TreeNode]) -> List[List[int]]:
        res = []
        if not root:
            return res
        q = deque([root])
        while q:
            lvl = []
            for _ in range(len(q)):
                node = q.popleft()
                lvl.append(node.val)
                if node.left: q.append(node.left)
                if node.right: q.append(node.right)
            res.append(lvl)
        return res`;
    const res1 = await runPythonTraceServer(pyLevelOrder, '[3,9,20,null,null,15,7]');
    expect(res1.status).toBe('ok');
    expect(res1.frames[res1.frames.length - 1].stdout).toContain('Output: [[3], [9, 20], [15, 7]]');
    const scenes1 = detectSceneForFrames(res1.frames, [], pyLevelOrder);
    const qItems1 = scenes1.flatMap((s) => s.queues.find((q) => q.name === 'q')?.items ?? []).map(String);
    expect(qItems1).toContain('9');
    expect(qItems1).toContain('20');

    const pyTemps = `class Solution:
    def dailyTemperatures(self, temperatures: List[int]) -> List[int]:
        res = [0] * len(temperatures)
        stack = []
        for i, t in enumerate(temperatures):
            while stack and t > temperatures[stack[-1]]:
                prev = stack.pop()
                res[prev] = i - prev
            stack.append(i)
        return res`;
    const res2 = await runPythonTraceServer(pyTemps, '[73,74,75,71,69,72,76,73]');
    expect(res2.status).toBe('ok');
    expect(res2.frames[res2.frames.length - 1].stdout).toContain('Output: [1, 1, 4, 2, 1, 1, 0, 0]');
  }, 30000);

  it('REG-19: Java and JS LeetCode levelOrder + helper-before-entry show real values in Queue without addresses', async () => {
    const javaCode = `class Solution {
    public List<List<Integer>> levelOrder(TreeNode root) {
        List<List<Integer>> bigList = new ArrayList<>();
        if (root == null) return bigList;
        Queue<TreeNode> q = new LinkedList<>();
        q.add(root);
        while (!q.isEmpty()) {
            int sz = q.size();
            List<Integer> smallList = new ArrayList<>();
            for (int i = 0; i < sz; i++) {
                TreeNode node = q.poll();
                smallList.add(node.val);
                if (node.left != null) q.add(node.left);
                if (node.right != null) q.add(node.right);
            }
            bigList.add(smallList);
        }
        return bigList;
    }
}`;
    const jRes = await runJavaTrace(javaCode, '[3,9,20,null,null,15,7]');
    expect(jRes.status).toBe('ok');
    expect(jRes.frames[jRes.frames.length - 1].stdout).toContain('Output: [[3], [9, 20], [15, 7]]');
    const jScenes = detectSceneForFrames(jRes.frames, [], javaCode);
    const jQItems = jScenes.flatMap((s) => s.queues.find((q) => q.name === 'q')?.items ?? []).map(String);
    expect(jQItems).toContain('9');
    expect(jQItems).toContain('20');

    const jsCode = `function helperNodeVal(n) { return n.val; }
var levelOrder = function(root) {
  const res = [];
  if (!root) return res;
  const q = [root];
  while (q.length > 0) {
    const sz = q.length;
    const lvl = [];
    for (let i = 0; i < sz; i++) {
      const node = q.shift();
      lvl.push(helperNodeVal(node));
      if (node.left) q.push(node.left);
      if (node.right) q.push(node.right);
    }
    res.push(lvl);
  }
  return res;
};`;
    const jsRes = executeInstrumentedJS(jsCode, '[3,9,20,null,null,15,7]');
    expect(jsRes.status).toBe('ok');
    expect(jsRes.frames[jsRes.frames.length - 1].stdout).toContain('Output: [[3],[9,20],[15,7]]');
    const jsScenes = detectSceneForFrames(jsRes.frames, [], jsCode);
    const jsQItems = jsScenes.flatMap((s) => s.queues.find((q) => q.name === 'q')?.items ?? []).map(String);
    expect(jsQItems).toContain('9');
    expect(jsQItems).toContain('20');
  }, 30000);

  it('REG-20: High-impact visualizers (HashMap, 2D DP Grid, PriorityQueue Heap, Graph) detect across C++, Python, Java, JS', async () => {
    const cppCode = `#include <iostream>
#include <vector>
#include <unordered_map>
#include <queue>
using namespace std;
int main() {
    unordered_map<int, int> seen;
    seen[2] = 0;
    seen[7] = 1;
    vector<vector<int>> dp(2, vector<int>(2, 0));
    dp[0][0] = 1;
    dp[1][1] = 2;
    priority_queue<int> pq;
    pq.push(3);
    pq.push(9);
    pq.push(5);
    cout << pq.top() << endl;
    return 0;
}`;
    const cppRes = await runCCppTrace('cpp', cppCode, '');
    expect(cppRes.status).toBe('ok');
    const cppScenes = detectSceneForFrames(cppRes.frames, [], cppCode);
    expect(cppScenes.some((s) => (s.maps?.length ?? 0) > 0 && s.maps![0].name === 'seen')).toBe(true);
    expect(cppScenes.some((s) => (s.grids?.length ?? 0) > 0 && s.grids![0].name === 'dp')).toBe(true);
    expect(
      cppScenes.some((s) => (s.heaps?.length ?? 0) > 0 && s.heaps![0].name === 'pq' && s.heaps![0].root?.value === '9')
    ).toBe(true);

    const pyGraph = `from collections import deque
adj = {0: [1, 2], 1: [2], 2: []}
q = deque([0])
visited = {0}
while q:
    u = q.popleft()
    for v in adj[u]:
        if v not in visited:
            visited.add(v)
            q.append(v)
print(len(visited))`;
    const pyRes = await runPythonTraceServer(pyGraph, '');
    expect(pyRes.status).toBe('ok');
    const pyScenes = detectSceneForFrames(pyRes.frames, [], pyGraph);
    expect(pyScenes.some((s) => (s.graphs?.length ?? 0) > 0 && s.graphs![0].edges.length === 3)).toBe(true);
    expect(pyScenes.some((s) => (s.sets?.length ?? 0) > 0 && s.sets![0].name === 'visited')).toBe(true);

    const jsMapCode = `const mp = new Map();
mp.set('x', 10);
mp.set('y', 20);
console.log(mp.get('y'));`;
    const jsRes = executeInstrumentedJS(jsMapCode, '');
    expect(jsRes.status).toBe('ok');
    const jsScenes = detectSceneForFrames(jsRes.frames, [], jsMapCode);
    expect(jsScenes.some((s) => (s.maps?.length ?? 0) > 0 && s.maps![0].entries.length === 2)).toBe(true);

    const javaCode = `import java.util.*;
public class Main {
    public static void main(String[] args) {
        Map<String, Integer> mp = new HashMap<>();
        mp.put("k1", 5);
        PriorityQueue<Integer> pq = new PriorityQueue<>();
        pq.add(10);
        pq.add(2);
        System.out.println(pq.peek());
    }
}`;
    const javaRes = await runJavaTrace(javaCode, '');
    expect(javaRes.status).toBe('ok');
    const javaScenes = detectSceneForFrames(javaRes.frames, [], javaCode);
    expect(javaScenes.some((s) => (s.maps?.length ?? 0) > 0 && s.maps![0].name === 'mp')).toBe(true);
    expect(javaScenes.some((s) => (s.heaps?.length ?? 0) > 0 && s.heaps![0].name === 'pq')).toBe(true);
  }, 30000);

  it('REG-21: Sliding window brackets detect windowRange across C++, Python, Java, and JS traces', async () => {
    const cppWindow = `#include <iostream>
#include <vector>
using namespace std;
int main() {
    vector<int> nums = {1, 8, 6, 2, 5};
    int left = 0, right = 4, best = 0;
    while (left < right) {
        int cur = min(nums[left], nums[right]) * (right - left);
        if (cur > best) best = cur;
        if (nums[left] < nums[right]) left++;
        else right--;
    }
    cout << best << endl;
    return 0;
}`;
    const cppRes = await runCCppTrace('cpp', cppWindow, '');
    expect(cppRes.status).toBe('ok');
    const cppScenes = detectSceneForFrames(cppRes.frames, [], cppWindow);
    expect(
      cppScenes.some((s) => s.arrays.some((a) => a.name === 'nums' && a.windowRange?.[0] === 0 && a.windowRange?.[1] === 4))
    ).toBe(true);

    const pyStrWindow = `s = "pwwkew"
left = 0
seen = set()
best = 0
for right in range(len(s)):
    while s[right] in seen:
        seen.remove(s[left])
        left += 1
    seen.add(s[right])
    best = max(best, right - left + 1)
print(best)`;
    const pyRes = await runPythonTraceServer(pyStrWindow, '');
    expect(pyRes.status).toBe('ok');
    const pyScenes = detectSceneForFrames(pyRes.frames, [], pyStrWindow);
    expect(
      pyScenes.some((s) => s.strings.some((st) => st.name === 's' && st.windowRange && st.windowRange[1] >= 2))
    ).toBe(true);

    const jsWindow = `const nums = [2, 1, 5, 1, 3];
let left = 0, sum = 0, best = 0;
for (let right = 0; right < nums.length; right++) {
  sum += nums[right];
  if (right - left + 1 > 3) { sum -= nums[left]; left++; }
  if (sum > best) best = sum;
}
console.log(best);`;
    const jsRes = executeInstrumentedJS(jsWindow, '');
    expect(jsRes.status).toBe('ok');
    const jsScenes = detectSceneForFrames(jsRes.frames, [], jsWindow);
    expect(
      jsScenes.some((s) => s.arrays.some((a) => a.name === 'nums' && a.windowRange?.[0] === 0 && a.windowRange?.[1] === 2))
    ).toBe(true);

    const javaWindow = `public class Main {
    public static void main(String[] args) {
        int[] nums = {3, 4, 7, 2, 1};
        int l = 1, r = 3;
        System.out.println(nums[l] + nums[r]);
    }
}`;
    const javaRes = await runJavaTrace(javaWindow, '');
    expect(javaRes.status).toBe('ok');
    const javaScenes = detectSceneForFrames(javaRes.frames, [], javaWindow);
    expect(
      javaScenes.some((s) => s.arrays.some((a) => a.name === 'nums' && a.windowRange?.[0] === 1 && a.windowRange?.[1] === 3))
    ).toBe(true);
  }, 30000);

  it('REG-22: Java LeetCode LinkedList partition runs cleanly with java language selected and animates LinkedList', async () => {
    const javaPartition = `class Solution {
    public ListNode partition(ListNode head, int x) {
        ListNode left = new ListNode(0);
        ListNode right = new ListNode(0);
        ListNode lTail = left;
        ListNode rTail = right;
        while(head != null){
            if(head.val < x){
                lTail.next = head;
                lTail = lTail.next;
            } else {
                rTail.next = head;
                rTail = rTail.next;
            }
            head = head.next;
        }
        rTail.next = null;
        lTail.next = right.next;
        return left.next;
    }
}`;
    const res = await runJavaTrace(javaPartition, '[1,4,3,2,5,2]\n3');
    expect(res.status).toBe('ok');
    expect(res.frames[res.frames.length - 1].stdout).toContain('Output: [1, 2, 2, 4, 3, 5]');
    const scenes = detectSceneForFrames(res.frames, [], javaPartition);
    expect(scenes.some((s) => s.linkedLists.length > 0)).toBe(true);
  }, 30000);

  it('REG-23: Final step keeps last active visual structure visible after function returns to module scope (JS & Python)', async () => {
    const jsStarter = `function solve(nums) {
  for (let i = 0; i < nums.length; i++) {
    console.log(nums[i]);
  }
}

solve([10, 20, 30, 40]);`;
    const jsRes = executeInstrumentedJS(jsStarter, '');
    expect(jsRes.status).toBe('ok');
    const jsScenes = detectSceneForFrames(jsRes.frames, [], jsStarter);
    const lastJsScene = jsScenes[jsScenes.length - 1];
    expect(lastJsScene.arrays).toHaveLength(1);
    expect(lastJsScene.arrays[0].values).toEqual([10, 20, 30, 40]);

    const pyCode = `def solve(nums):
    for i in range(len(nums)):
        print(nums[i])

solve([10, 20, 30, 40])`;
    const pyRes = await runPythonTraceServer(pyCode, '');
    expect(pyRes.status).toBe('ok');
    const pyScenes = detectSceneForFrames(pyRes.frames, [], pyCode);
    const lastPyScene = pyScenes[pyScenes.length - 1];
    expect(lastPyScene.arrays).toHaveLength(1);
    expect(lastPyScene.arrays[0].values).toEqual([10, 20, 30, 40]);
  }, 30000);

  it('REG-24: Doubly Linked List with prev/next links visualizes accurately across JS, Python, C, C++, and Java', async () => {
    const jsDll = `class DNode {
  constructor(val) { this.val = val; this.prev = null; this.next = null; }
}
const a = new DNode(1), b = new DNode(2), c = new DNode(3);
a.next = b; b.prev = a;
b.next = c; c.prev = b;
const head = a;
console.log(head.next.next.prev.val);`;
    const jsRes = executeInstrumentedJS(jsDll, '');
    expect(jsRes.status).toBe('ok');
    const jsScenes = detectSceneForFrames(jsRes.frames, [], jsDll);
    expect(
      jsScenes.some(
        (s) =>
          s.linkedLists.some(
            (ll) =>
              ll.variant === 'doubly' &&
              ll.nodes.map((n) => n.value).join(',') === '1,2,3' &&
              ll.nodes[1].prevId === ll.nodes[0].id
          )
      )
    ).toBe(true);

    const pyDll = `class DNode:
    def __init__(self, val):
        self.val = val
        self.prev = None
        self.next = None

a = DNode(10)
b = DNode(20)
a.next = b
b.prev = a
head = a
print(head.next.prev.val)`;
    const pyRes = await runPythonTraceServer(pyDll, '');
    expect(pyRes.status).toBe('ok');
    const pyScenes = detectSceneForFrames(pyRes.frames, [], pyDll);
    expect(
      pyScenes.some((s) => s.linkedLists.some((ll) => ll.variant === 'doubly' && ll.nodes.length === 2))
    ).toBe(true);

    const cDll = `#include <stdio.h>
#include <stdlib.h>
typedef struct DNode {
    int val;
    struct DNode* prev;
    struct DNode* next;
} DNode;
int main() {
    DNode* a = malloc(sizeof(DNode));
    DNode* b = malloc(sizeof(DNode));
    a->val = 5; a->prev = NULL; a->next = b;
    b->val = 15; b->prev = a; b->next = NULL;
    DNode* head = a;
    printf("%d\\n", head->next->prev->val);
    return 0;
}`;
    const cRes = await runCCppTrace('c', cDll, '');
    expect(cRes.status).toBe('ok');
    const cScenes = detectSceneForFrames(cRes.frames, [], cDll);
    expect(
      cScenes.some(
        (s) =>
          s.linkedLists.some(
            (ll) => ll.variant === 'doubly' && ll.nodes.map((n) => n.value).join(',') === '5,15'
          )
      )
    ).toBe(true);

    const cppDll = `#include <iostream>
using namespace std;
struct DNode {
    int val;
    DNode* prev;
    DNode* next;
    DNode(int v) : val(v), prev(nullptr), next(nullptr) {}
};
int main() {
    DNode* a = new DNode(7);
    DNode* b = new DNode(14);
    DNode* c = new DNode(21);
    a->next = b; b->prev = a;
    b->next = c; c->prev = b;
    DNode* head = a;
    cout << head->next->next->prev->val << endl;
    return 0;
}`;
    const cppRes = await runCCppTrace('cpp', cppDll, '');
    expect(cppRes.status).toBe('ok');
    const cppScenes = detectSceneForFrames(cppRes.frames, [], cppDll);
    expect(
      cppScenes.some(
        (s) =>
          s.linkedLists.some(
            (ll) => ll.variant === 'doubly' && ll.nodes.map((n) => n.value).join(',') === '7,14,21'
          )
      )
    ).toBe(true);

    const javaDll = `public class Main {
    static class DNode {
        int val;
        DNode prev;
        DNode next;
        DNode(int v) { val = v; }
    }
    public static void main(String[] args) {
        DNode a = new DNode(100);
        DNode b = new DNode(200);
        a.next = b;
        b.prev = a;
        DNode head = a;
        System.out.println(head.next.prev.val);
    }
}`;
    const javaRes = await runJavaTrace(javaDll, '');
    expect(javaRes.status).toBe('ok');
    const javaScenes = detectSceneForFrames(javaRes.frames, [], javaDll);
    expect(
      javaScenes.some(
        (s) =>
          s.linkedLists.some(
            (ll) => ll.variant === 'doubly' && ll.nodes.map((n) => n.value).join(',') === '100,200'
          )
      )
    ).toBe(true);
  }, 45000);

  it('REG-25: LeetCode LinkedList Cycle test cases ([3,2,0,-4]\\n1 and pos=-1) link cycles accurately across JS, Python, C++, and Java', async () => {
    const jsCycle = `var hasCycle = function(head) {
  let slow = head, fast = head;
  while (fast && fast.next) {
    slow = slow.next;
    fast = fast.next.next;
    if (slow === fast) return true;
  }
  return false;
};`;
    const jsTrue = executeInstrumentedJS(jsCycle, '[3,2,0,-4]\n1');
    expect(jsTrue.status).toBe('ok');
    expect(jsTrue.frames[jsTrue.frames.length - 1].stdout).toContain('Output: true');
    const jsTrueScenes = detectSceneForFrames(jsTrue.frames, [], jsCycle);
    const firstJsLl = jsTrueScenes.find((s) => s.linkedLists.length > 0)?.linkedLists[0];
    expect(firstJsLl?.hasCycle).toBe(false);
    expect(jsTrueScenes[jsTrueScenes.length - 1].linkedLists[0].hasCycle).toBe(true);

    const jsFalse = executeInstrumentedJS(jsCycle, '[3,2,0,-4]\n-1');
    expect(jsFalse.frames[jsFalse.frames.length - 1].stdout).toContain('Output: false');

    const pyCycle = `class Solution:
    def hasCycle(self, head: Optional[ListNode]) -> bool:
        slow = fast = head
        while fast and fast.next:
            slow = slow.next
            fast = fast.next.next
            if slow is fast:
                return True
        return False`;
    const pyTrue = await runPythonTraceServer(pyCycle, 'Input: head = [3,2,0,-4], pos = 1');
    expect(pyTrue.status).toBe('ok');
    expect(pyTrue.frames[pyTrue.frames.length - 1].stdout).toContain('Output: True');

    const cppCycle = `class Solution {
public:
    bool hasCycle(ListNode *head) {
        ListNode *slow = head, *fast = head;
        while (fast && fast->next) {
            slow = slow->next;
            fast = fast->next->next;
            if (slow == fast) return true;
        }
        return false;
    }
};`;
    const cppTrue = await runCCppTrace('cpp', cppCycle, '[3,2,0,-4]\n1');
    expect(cppTrue.status).toBe('ok');
    expect(cppTrue.frames[cppTrue.frames.length - 1].stdout).toContain('Output: true');

    const javaCycle = `public class Solution {
    public boolean hasCycle(ListNode head) {
        ListNode slow = head, fast = head;
        while (fast != null && fast.next != null) {
            slow = slow.next;
            fast = fast.next.next;
            if (slow == fast) return true;
        }
        return false;
    }
}`;
    const javaTrue = await runJavaTrace(javaCycle, '[3,2,0,-4]\n1');
    expect(javaTrue.status).toBe('ok');
    expect(javaTrue.frames[javaTrue.frames.length - 1].stdout).toContain('Output: true');
    const javaFalse = await runJavaTrace(javaCycle, '[3,2,0,-4]\n-1');
    expect(javaFalse.frames[javaFalse.frames.length - 1].stdout).toContain('Output: false');
  }, 45000);
});
