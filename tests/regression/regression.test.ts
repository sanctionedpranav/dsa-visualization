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
});
