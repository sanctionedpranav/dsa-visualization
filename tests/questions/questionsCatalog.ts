import type { QuestionType, SupportedLanguage } from '../../client/types/trace';

export type QuestionCategory =
  | 'array'
  | 'string'
  | 'linked-list'
  | 'stack'
  | 'queue'
  | 'tree'
  | 'recursion'
  | 'math';

export interface QuestionCase {
  id: string;
  title: string;
  category: QuestionCategory;
  language: SupportedLanguage;
  questionType?: QuestionType;
  stdin?: string;
  code: string;
  expectedStdoutIncludes?: string;
  /** Which visual structures must appear at least once across the scenes */
  expectVisuals: {
    arrays?: boolean;
    strings?: boolean;
    linkedLists?: boolean;
    stacks?: boolean;
    queues?: boolean;
    trees?: boolean;
    recursion?: boolean;
    callTree?: boolean;
    math?: boolean;
  };
}

export const QUESTIONS_70: QuestionCase[] = [
  // =========================================================================
  // 1. ARRAY (10 questions)
  // =========================================================================
  {
    id: 'arr-01',
    title: 'Bubble Sort (JS)',
    category: 'array',
    language: 'javascript',
    code: `function bubbleSort(arr) {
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
  return arr;
}
const arr = [64, 34, 25, 12, 22, 11];
bubbleSort(arr);
console.log("Sorted:", arr.join(","));`,
    expectedStdoutIncludes: 'Sorted: 11,12,22,25,34,64',
    expectVisuals: { arrays: true },
  },
  {
    id: 'arr-02',
    title: 'Binary Search (JS)',
    category: 'array',
    language: 'javascript',
    code: `function binarySearch(nums, target) {
  let left = 0, right = nums.length - 1;
  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    if (nums[mid] === target) {
      console.log("Found:", mid);
      return mid;
    }
    if (nums[mid] < target) left = mid + 1;
    else right = mid - 1;
  }
  return -1;
}
binarySearch([3, 8, 14, 21, 29, 35, 42, 57], 42);`,
    expectedStdoutIncludes: 'Found: 6',
    expectVisuals: { arrays: true },
  },
  {
    id: 'arr-03',
    title: 'Two Sum Sorted Two-Pointers (Python)',
    category: 'array',
    language: 'python',
    code: `nums = [2, 5, 7, 11, 15, 19]
target = 18
left, right = 0, len(nums) - 1
while left < right:
    s = nums[left] + nums[right]
    if s == target:
        print("Pair:", left, right)
        break
    elif s < target:
        left += 1
    else:
        right -= 1`,
    expectedStdoutIncludes: 'Pair: 2 3',
    expectVisuals: { arrays: true },
  },
  {
    id: 'arr-04',
    title: 'Selection Sort Decayed Param (C++)',
    category: 'array',
    language: 'cpp',
    code: `#include <iostream>
using namespace std;

void selectionSort(int nums[], int n) {
    for (int i = 0; i < n - 1; i++) {
        int minIdx = i;
        for (int j = i + 1; j < n; j++) {
            if (nums[j] < nums[minIdx]) minIdx = j;
        }
        int tmp = nums[i];
        nums[i] = nums[minIdx];
        nums[minIdx] = tmp;
    }
}

int main() {
    int nums[] = {50, 10, 40, 20, 30};
    selectionSort(nums, 5);
    for (int x : nums) cout << x << " ";
    return 0;
}`,
    expectedStdoutIncludes: '10 20 30 40 50',
    expectVisuals: { arrays: true },
  },
  {
    id: 'arr-05',
    title: 'Insertion Sort (Python)',
    category: 'array',
    language: 'python',
    code: `arr = [29, 10, 14, 37, 13, 25]
for i in range(1, len(arr)):
    key = arr[i]
    j = i - 1
    while j >= 0 and arr[j] > key:
        arr[j + 1] = arr[j]
        j -= 1
    arr[j + 1] = key
print("Sorted:", arr)`,
    expectedStdoutIncludes: '[10, 13, 14, 25, 29, 37]',
    expectVisuals: { arrays: true },
  },
  {
    id: 'arr-06',
    title: 'Dutch National Flag 3-Pointer Partition (JS)',
    category: 'array',
    language: 'javascript',
    code: `const arr = [2, 0, 2, 1, 1, 0];
let low = 0, mid = 0, high = arr.length - 1;
while (mid <= high) {
  if (arr[mid] === 0) {
    [arr[low], arr[mid]] = [arr[mid], arr[low]];
    low++; mid++;
  } else if (arr[mid] === 1) {
    mid++;
  } else {
    [arr[mid], arr[high]] = [arr[high], arr[mid]];
    high--;
  }
}
console.log("Colors:", arr.join(","));`,
    expectedStdoutIncludes: 'Colors: 0,0,1,1,2,2',
    expectVisuals: { arrays: true },
  },
  {
    id: 'arr-07',
    title: 'Sliding Window Max Subarray Sum (C)',
    category: 'array',
    language: 'c',
    code: `#include <stdio.h>
int main() {
    int arr[6] = {2, 1, 5, 1, 3, 2};
    int k = 3;
    int win = 0, best = 0;
    for (int i = 0; i < 6; i++) {
        win += arr[i];
        if (i >= k - 1) {
            if (win > best) best = win;
            win -= arr[i - (k - 1)];
        }
    }
    printf("Max: %d\\n", best);
    return 0;
}`,
    expectedStdoutIncludes: 'Max: 9',
    expectVisuals: { arrays: true },
  },
  {
    id: 'arr-08',
    title: 'Move Zeroes In-Place (Java)',
    category: 'array',
    language: 'java',
    code: `public class Main {
    public static void main(String[] args) {
        int[] nums = {0, 1, 0, 3, 12};
        int pos = 0;
        for (int i = 0; i < nums.length; i++) {
            if (nums[i] != 0) {
                int tmp = nums[pos];
                nums[pos] = nums[i];
                nums[i] = tmp;
                pos++;
            }
        }
        System.out.println("Done pos=" + pos);
    }
}`,
    expectedStdoutIncludes: 'Done pos=3',
    expectVisuals: { arrays: true },
  },
  {
    id: 'arr-09',
    title: 'Prefix Sum Array Builder (Python)',
    category: 'array',
    language: 'python',
    code: `nums = [3, 1, 4, 1, 5, 9]
prefix = [0] * len(nums)
running = 0
for i in range(len(nums)):
    running += nums[i]
    prefix[i] = running
print("Prefix:", prefix)`,
    expectedStdoutIncludes: '[3, 4, 8, 9, 14, 23]',
    expectVisuals: { arrays: true },
  },
  {
    id: 'arr-10',
    title: 'Lomuto QuickSort Partition (C++)',
    category: 'array',
    language: 'cpp',
    code: `#include <iostream>
using namespace std;

int main() {
    int nums[] = {10, 80, 30, 90, 40, 50, 70};
    int n = 7, pivot = nums[n - 1], i = -1;
    for (int j = 0; j < n - 1; j++) {
        if (nums[j] <= pivot) {
            i++;
            int t = nums[i]; nums[i] = nums[j]; nums[j] = t;
        }
    }
    int t = nums[i + 1]; nums[i + 1] = nums[n - 1]; nums[n - 1] = t;
    cout << "PivotIdx: " << (i + 1) << "\\n";
    return 0;
}`,
    expectedStdoutIncludes: 'PivotIdx: 4',
    expectVisuals: { arrays: true },
  },

  // =========================================================================
  // 2. LINKED LIST (10 questions)
  // =========================================================================
  {
    id: 'll-01',
    title: 'Reverse Linked List Iterative (JS)',
    category: 'linked-list',
    language: 'javascript',
    code: `class ListNode {
  constructor(val, next = null) { this.val = val; this.next = next; }
}
const head = new ListNode(10, new ListNode(20, new ListNode(30, new ListNode(40))));
let prev = null, curr = head;
while (curr !== null) {
  const nxt = curr.next;
  curr.next = prev;
  prev = curr;
  curr = nxt;
}
console.log("Head:", prev.val);`,
    expectedStdoutIncludes: 'Head: 40',
    expectVisuals: { linkedLists: true },
  },
  {
    id: 'll-02',
    title: 'Middle of Linked List Slow/Fast (Python)',
    category: 'linked-list',
    language: 'python',
    code: `class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

head = ListNode(1, ListNode(2, ListNode(3, ListNode(4, ListNode(5)))))
slow = head
fast = head
while fast and fast.next:
    slow = slow.next
    fast = fast.next.next
print("Middle:", slow.val)`,
    expectedStdoutIncludes: 'Middle: 3',
    expectVisuals: { linkedLists: true },
  },
  {
    id: 'll-03',
    title: 'Linked List Cycle Detection (JS)',
    category: 'linked-list',
    language: 'javascript',
    code: `class ListNode {
  constructor(val, next = null) { this.val = val; this.next = next; }
}
const n1 = new ListNode(3);
const n2 = new ListNode(2);
const n3 = new ListNode(0);
const n4 = new ListNode(-4);
n1.next = n2; n2.next = n3; n3.next = n4; n4.next = n2;
let slow = n1, fast = n1, found = false;
while (fast && fast.next) {
  slow = slow.next;
  fast = fast.next.next;
  if (slow === fast) { found = true; break; }
}
console.log("Cycle:", found);`,
    expectedStdoutIncludes: 'Cycle: true',
    expectVisuals: { linkedLists: true },
  },
  {
    id: 'll-04',
    title: 'Delete Target Node in List (C++)',
    category: 'linked-list',
    language: 'cpp',
    code: `#include <iostream>
struct ListNode { int val; ListNode* next; };
int main() {
    ListNode* n4 = new ListNode{40, nullptr};
    ListNode* n3 = new ListNode{30, n4};
    ListNode* n2 = new ListNode{20, n3};
    ListNode* head = new ListNode{10, n2};
    ListNode* curr = head;
    while (curr->next && curr->next->val != 30) {
        curr = curr->next;
    }
    if (curr->next) curr->next = curr->next->next;
    std::cout << "After 20: " << head->next->next->val << "\\n";
    return 0;
}`,
    expectedStdoutIncludes: 'After 20: 40',
    expectVisuals: { linkedLists: true },
  },
  {
    id: 'll-05',
    title: 'Merge Two Sorted Lists (Python)',
    category: 'linked-list',
    language: 'python',
    code: `class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

l1 = ListNode(1, ListNode(4, ListNode(7)))
l2 = ListNode(2, ListNode(5))
dummy = ListNode(0)
tail = dummy
while l1 and l2:
    if l1.val <= l2.val:
        tail.next = l1
        l1 = l1.next
    else:
        tail.next = l2
        l2 = l2.next
    tail = tail.next
tail.next = l1 or l2
print("Merged start:", dummy.next.val, dummy.next.next.val)`,
    expectedStdoutIncludes: 'Merged start: 1 2',
    expectVisuals: { linkedLists: true },
  },
  {
    id: 'll-06',
    title: 'Remove Nth Node From End (JS)',
    category: 'linked-list',
    language: 'javascript',
    code: `class ListNode { constructor(val, next = null) { this.val = val; this.next = next; } }
const dummy = new ListNode(0, new ListNode(1, new ListNode(2, new ListNode(3, new ListNode(4)))));
let first = dummy, second = dummy;
for (let i = 0; i <= 2; i++) first = first.next;
while (first !== null) { first = first.next; second = second.next; }
second.next = second.next.next;
console.log("Second next:", second.next.val);`,
    expectedStdoutIncludes: 'Second next: 4',
    expectVisuals: { linkedLists: true },
  },
  {
    id: 'll-07',
    title: 'Malloc Linked List Traversal & Sum (C)',
    category: 'linked-list',
    language: 'c',
    code: `#include <stdio.h>
#include <stdlib.h>
typedef struct Node { int val; struct Node* next; } Node;
int main() {
    Node* a = malloc(sizeof(Node));
    Node* b = malloc(sizeof(Node));
    Node* c = malloc(sizeof(Node));
    a->val = 5; a->next = b;
    b->val = 15; b->next = c;
    c->val = 25; c->next = NULL;
    int sum = 0;
    for (Node* p = a; p != NULL; p = p->next) sum += p->val;
    printf("Sum: %d\\n", sum);
    return 0;
}`,
    expectedStdoutIncludes: 'Sum: 45',
    expectVisuals: { linkedLists: true },
  },
  {
    id: 'll-08',
    title: 'LeetCode Reverse List Solution (Java)',
    category: 'linked-list',
    language: 'java',
    stdin: '[10,20,30,40]',
    code: `class Solution {
    public ListNode reverseList(ListNode head) {
        ListNode prev = null;
        ListNode curr = head;
        while (curr != null) {
            ListNode nxt = curr.next;
            curr.next = prev;
            prev = curr;
            curr = nxt;
        }
        return prev;
    }
}`,
    expectedStdoutIncludes: 'Output: [40, 30, 20, 10]',
    expectVisuals: { linkedLists: true },
  },
  {
    id: 'll-09',
    title: 'Append Node at End of List (Python)',
    category: 'linked-list',
    language: 'python',
    code: `class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

head = ListNode(10, ListNode(20))
curr = head
while curr.next is not None:
    curr = curr.next
curr.next = ListNode(30)
print("Tail:", curr.next.val)`,
    expectedStdoutIncludes: 'Tail: 30',
    expectVisuals: { linkedLists: true },
  },
  {
    id: 'll-10',
    title: 'Remove Duplicates Sorted List (JS)',
    category: 'linked-list',
    language: 'javascript',
    code: `class ListNode { constructor(val, next = null) { this.val = val; this.next = next; } }
const head = new ListNode(1, new ListNode(1, new ListNode(2, new ListNode(3, new ListNode(3)))));
let curr = head;
while (curr && curr.next) {
  if (curr.val === curr.next.val) curr.next = curr.next.next;
  else curr = curr.next;
}
console.log("Second:", head.next.val);`,
    expectedStdoutIncludes: 'Second: 2',
    expectVisuals: { linkedLists: true },
  },

  // =========================================================================
  // 3. STACK (10 questions)
  // =========================================================================
  {
    id: 'stk-01',
    title: 'Valid Parentheses Check (JS)',
    category: 'stack',
    language: 'javascript',
    code: `function isValid(s) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);
    else if (stack.pop() !== pairs[ch]) return false;
  }
  return stack.length === 0;
}
console.log("Valid:", isValid("({[]})"));`,
    expectedStdoutIncludes: 'Valid: true',
    expectVisuals: { stacks: true },
  },
  {
    id: 'stk-02',
    title: 'Reverse Array via Stack (Python)',
    category: 'stack',
    language: 'python',
    code: `stack = []
for ch in ["a", "b", "c", "d"]:
    stack.append(ch)
out = []
while stack:
    out.append(stack.pop())
print("Rev:", "".join(out))`,
    expectedStdoutIncludes: 'Rev: dcba',
    expectVisuals: { stacks: true },
  },
  {
    id: 'stk-03',
    title: 'Evaluate Reverse Polish Notation (JS)',
    category: 'stack',
    language: 'javascript',
    questionType: 'stack',
    code: `const tokens = ["2", "3", "+", "4", "*"];
const stack = [];
for (let i = 0; i < tokens.length; i++) {
  const t = tokens[i];
  if (t === "+") stack.push(stack.pop() + stack.pop());
  else if (t === "*") stack.push(stack.pop() * stack.pop());
  else stack.push(Number(t));
}
console.log("RPN:", stack[0]);`,
    expectedStdoutIncludes: 'RPN: 20',
    expectVisuals: { stacks: true },
  },
  {
    id: 'stk-04',
    title: 'C++ std::stack Push & Pop (C++)',
    category: 'stack',
    language: 'cpp',
    questionType: 'stack',
    code: `#include <iostream>
#include <stack>
using namespace std;
int main() {
    stack<int> st;
    for (int x : {10, 20, 30, 40}) st.push(x);
    int topSum = 0;
    while (!st.empty()) {
        topSum += st.top();
        st.pop();
    }
    cout << "Sum: " << topSum << "\\n";
    return 0;
}`,
    expectedStdoutIncludes: 'Sum: 100',
    expectVisuals: { stacks: true },
  },
  {
    id: 'stk-05',
    title: 'Monotonic Next Greater Stack (Python)',
    category: 'stack',
    language: 'python',
    questionType: 'stack',
    code: `nums = [2, 1, 5, 6, 2]
stack = []
ans = [-1] * len(nums)
for i, x in enumerate(nums):
    while stack and nums[stack[-1]] < x:
        idx = stack.pop()
        ans[idx] = x
    stack.append(i)
print("NGE:", ans)`,
    expectedStdoutIncludes: 'NGE: [5, 5, 6, -1, -1]',
    expectVisuals: { stacks: true },
  },
  {
    id: 'stk-06',
    title: 'Remove Adjacent Duplicate Characters (JS)',
    category: 'stack',
    language: 'javascript',
    code: `const s = "abbaca";
const stack = [];
for (let i = 0; i < s.length; i++) {
  const ch = s[i];
  if (stack.length > 0 && stack[stack.length - 1] === ch) stack.pop();
  else stack.push(ch);
}
console.log("Cleaned:", stack.join(""));`,
    expectedStdoutIncludes: 'Cleaned: ca',
    expectVisuals: { stacks: true },
  },
  {
    id: 'stk-07',
    title: 'Java Stack Base-2 Remainder Digits (Java)',
    category: 'stack',
    language: 'java',
    questionType: 'stack',
    code: `import java.util.*;
public class Main {
    public static void main(String[] args) {
        Stack<Integer> st = new Stack<>();
        int n = 13;
        while (n > 0) {
            st.push(n % 2);
            n /= 2;
        }
        StringBuilder sb = new StringBuilder();
        while (!st.isEmpty()) sb.append(st.pop());
        System.out.println("Bin: " + sb);
    }
}`,
    expectedStdoutIncludes: 'Bin: 1101',
    expectVisuals: { stacks: true },
  },
  {
    id: 'stk-08',
    title: 'Baseball Game Stack Scores (JS)',
    category: 'stack',
    language: 'javascript',
    questionType: 'stack',
    code: `const ops = ["5", "2", "C", "D", "+"];
const stk = [];
for (let i = 0; i < ops.length; i++) {
  const op = ops[i];
  if (op === "C") stk.pop();
  else if (op === "D") stk.push(stk[stk.length - 1] * 2);
  else if (op === "+") stk.push(stk[stk.length - 1] + stk[stk.length - 2]);
  else stk.push(Number(op));
}
console.log("Score:", stk.reduce((a, b) => a + b, 0));`,
    expectedStdoutIncludes: 'Score: 30',
    expectVisuals: { stacks: true },
  },
  {
    id: 'stk-09',
    title: 'Asteroid Collision Stack (Python)',
    category: 'stack',
    language: 'python',
    questionType: 'stack',
    code: `stack = []
for a in [5, 10, -5, -12, 8]:
    alive = True
    while stack and a < 0 < stack[-1]:
        if stack[-1] < -a:
            stack.pop()
            continue
        elif stack[-1] == -a:
            stack.pop()
        alive = False
        break
    if alive:
        stack.append(a)
print("Survived:", stack)`,
    expectedStdoutIncludes: 'Survived: [-12, 8]',
    expectVisuals: { stacks: true },
  },
  {
    id: 'stk-10',
    title: 'Unix Simplify Path Segments Stack (JS)',
    category: 'stack',
    language: 'javascript',
    code: `const parts = ["home", "user", "..", "dsa", ".", "notes"];
const stack = [];
for (let i = 0; i < parts.length; i++) {
  const p = parts[i];
  if (p === "..") stack.pop();
  else if (p !== ".") stack.push(p);
}
console.log("Path: /" + stack.join("/"));`,
    expectedStdoutIncludes: 'Path: /home/dsa/notes',
    expectVisuals: { stacks: true },
  },

  // =========================================================================
  // 4. QUEUE (10 questions)
  // =========================================================================
  {
    id: 'q-01',
    title: 'FIFO Task Service Queue (JS)',
    category: 'queue',
    language: 'javascript',
    code: `const queue = [10, 20, 30];
queue.push(40);
queue.push(50);
let last = 0;
while (queue.length > 0) {
  last = queue.shift();
}
console.log("Last:", last);`,
    expectedStdoutIncludes: 'Last: 50',
    expectVisuals: { queues: true },
  },
  {
    id: 'q-02',
    title: 'Python Deque Queue Operations (Python)',
    category: 'queue',
    language: 'python',
    code: `from collections import deque
q = deque([100, 200])
q.append(300)
q.append(400)
served = []
while q:
    served.append(q.popleft())
print("Served:", served)`,
    expectedStdoutIncludes: 'Served: [100, 200, 300, 400]',
    expectVisuals: { queues: true },
  },
  {
    id: 'q-03',
    title: 'Josephus Circular Queue Rotation (JS)',
    category: 'queue',
    language: 'javascript',
    code: `const queue = [1, 2, 3, 4, 5];
while (queue.length > 1) {
  queue.push(queue.shift());
  queue.shift();
}
console.log("Winner:", queue[0]);`,
    expectedStdoutIncludes: 'Winner: 3',
    expectVisuals: { queues: true },
  },
  {
    id: 'q-04',
    title: 'C++ std::queue FIFO Drain (C++)',
    category: 'queue',
    language: 'cpp',
    questionType: 'queue',
    code: `#include <iostream>
#include <queue>
using namespace std;
int main() {
    queue<int> q;
    q.push(11); q.push(22); q.push(33); q.push(44);
    int last = 0;
    while (!q.empty()) {
        last = q.front();
        q.pop();
    }
    cout << "Last dequeued: " << last << "\\n";
    return 0;
}`,
    expectedStdoutIncludes: 'Last dequeued: 44',
    expectVisuals: { queues: true },
  },
  {
    id: 'q-05',
    title: 'Generate Binary Strings 1..5 BFS Queue (JS)',
    category: 'queue',
    language: 'javascript',
    code: `const queue = ["1"];
const out = [];
for (let i = 0; i < 5; i++) {
  const cur = queue.shift();
  out.push(cur);
  queue.push(cur + "0");
  queue.push(cur + "1");
}
console.log("Bins:", out.join(","));`,
    expectedStdoutIncludes: 'Bins: 1,10,11,100,101',
    expectVisuals: { queues: true },
  },
  {
    id: 'q-06',
    title: 'Moving Average Window Queue (Python)',
    category: 'queue',
    language: 'python',
    code: `from collections import deque
queue = deque()
stream = [1, 10, 3, 5]
total = 0
for val in stream:
    queue.append(val)
    total += val
    if len(queue) > 3:
        total -= queue.popleft()
print("Avg:", round(total / len(queue), 2))`,
    expectedStdoutIncludes: 'Avg: 6.0',
    expectVisuals: { queues: true },
  },
  {
    id: 'q-07',
    title: 'Recent Requests Sliding Window Queue (JS)',
    category: 'queue',
    language: 'javascript',
    code: `const pings = [1, 100, 3001, 3002, 6500];
const queue = [];
let lastCount = 0;
for (let i = 0; i < pings.length; i++) {
  const t = pings[i];
  queue.push(t);
  while (queue[0] < t - 3000) queue.shift();
  lastCount = queue.length;
}
console.log("Window size:", lastCount);`,
    expectedStdoutIncludes: 'Window size: 1',
    expectVisuals: { queues: true },
  },
  {
    id: 'q-08',
    title: 'Java LinkedList Queue Offer & Poll (Java)',
    category: 'queue',
    language: 'java',
    questionType: 'queue',
    code: `import java.util.*;
public class Main {
    public static void main(String[] args) {
        Queue<Integer> q = new LinkedList<>();
        q.offer(7); q.offer(14); q.offer(21);
        int first = q.poll();
        q.offer(28);
        System.out.println("First=" + first + " Next=" + q.peek());
    }
}`,
    expectedStdoutIncludes: 'First=7 Next=14',
    expectVisuals: { queues: true },
  },
  {
    id: 'q-09',
    title: 'Number of Students Unable to Eat Queue (JS)',
    category: 'queue',
    language: 'javascript',
    questionType: 'queue',
    code: `const q = [1, 1, 0, 0];
const sandwiches = [0, 1, 0, 1];
let si = 0, rot = 0;
while (q.length > 0 && rot < q.length) {
  if (q[0] === sandwiches[si]) {
    q.shift(); si++; rot = 0;
  } else {
    q.push(q.shift()); rot++;
  }
}
console.log("Hungry:", q.length);`,
    expectedStdoutIncludes: 'Hungry: 0',
    expectVisuals: { queues: true },
  },
  {
    id: 'q-10',
    title: 'Time Needed to Buy Tickets Queue (Python)',
    category: 'queue',
    language: 'python',
    code: `from collections import deque
tickets = [2, 3, 2]
q = deque([0, 1, 2])
time = 0
while q:
    i = q.popleft()
    tickets[i] -= 1
    time += 1
    if tickets[i] > 0:
        q.append(i)
print("Total time:", time)`,
    expectedStdoutIncludes: 'Total time: 7',
    expectVisuals: { queues: true },
  },

  // =========================================================================
  // 5. TREE (10 questions)
  // =========================================================================
  {
    id: 'tree-01',
    title: 'BST Inorder Traversal (JS)',
    category: 'tree',
    language: 'javascript',
    code: `class TreeNode { constructor(val, left = null, right = null) { this.val = val; this.left = left; this.right = right; } }
const root = new TreeNode(50, new TreeNode(30, new TreeNode(20), new TreeNode(40)), new TreeNode(70, new TreeNode(60), new TreeNode(80)));
const order = [];
function inorder(node) {
  if (!node) return;
  inorder(node.left);
  order.push(node.val);
  inorder(node.right);
}
inorder(root);
console.log("Inorder:", order.join(","));`,
    expectedStdoutIncludes: 'Inorder: 20,30,40,50,60,70,80',
    expectVisuals: { trees: true, recursion: true, callTree: true },
  },
  {
    id: 'tree-02',
    title: 'LeetCode Max Depth of Binary Tree (C++)',
    category: 'tree',
    language: 'cpp',
    stdin: '[3,9,20,null,null,15,7]',
    code: `class Solution {
public:
    int maxDepth(TreeNode* root) {
        if (root == nullptr) return 0;
        int left = maxDepth(root->left);
        int right = maxDepth(root->right);
        return 1 + max(left, right);
    }
};`,
    expectedStdoutIncludes: 'Output: 3',
    expectVisuals: { trees: true, recursion: true, callTree: true },
  },
  {
    id: 'tree-03',
    title: 'Binary Tree Preorder Sum (Python)',
    category: 'tree',
    language: 'python',
    code: `class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val; self.left = left; self.right = right

root = TreeNode(10, TreeNode(5, TreeNode(2), TreeNode(7)), TreeNode(15, None, TreeNode(20)))
def preorder_sum(node):
    if not node:
        return 0
    l = preorder_sum(node.left)
    r = preorder_sum(node.right)
    return node.val + l + r

print("Sum:", preorder_sum(root))`,
    expectedStdoutIncludes: 'Sum: 59',
    expectVisuals: { trees: true, recursion: true, callTree: true },
  },
  {
    id: 'tree-04',
    title: 'Count Total Nodes in Binary Tree (JS)',
    category: 'tree',
    language: 'javascript',
    code: `class TreeNode { constructor(val, left = null, right = null) { this.val = val; this.left = left; this.right = right; } }
const root = new TreeNode(1, new TreeNode(2, new TreeNode(4), new TreeNode(5)), new TreeNode(3));
function countNodes(node) {
  if (!node) return 0;
  const l = countNodes(node.left);
  const r = countNodes(node.right);
  return 1 + l + r;
}
console.log("Count:", countNodes(root));`,
    expectedStdoutIncludes: 'Count: 5',
    expectVisuals: { trees: true, recursion: true, callTree: true },
  },
  {
    id: 'tree-05',
    title: 'Invert Binary Tree In-Place (JS)',
    category: 'tree',
    language: 'javascript',
    code: `class TreeNode { constructor(val, left = null, right = null) { this.val = val; this.left = left; this.right = right; } }
const root = new TreeNode(4, new TreeNode(2, new TreeNode(1), new TreeNode(3)), new TreeNode(7, new TreeNode(6), new TreeNode(9)));
function invert(node) {
  if (!node) return null;
  const tmp = node.left;
  node.left = node.right;
  node.right = tmp;
  invert(node.left);
  invert(node.right);
  return node;
}
invert(root);
console.log("Root left:", root.left.val);`,
    expectedStdoutIncludes: 'Root left: 7',
    expectVisuals: { trees: true, recursion: true, callTree: true },
  },
  {
    id: 'tree-06',
    title: 'Find Minimum Value in BST Iterative (Python)',
    category: 'tree',
    language: 'python',
    code: `class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val; self.left = left; self.right = right

root = TreeNode(20, TreeNode(10, TreeNode(4), TreeNode(14)), TreeNode(30))
curr = root
while curr.left is not None:
    curr = curr.left
print("Min:", curr.val)`,
    expectedStdoutIncludes: 'Min: 4',
    expectVisuals: { trees: true },
  },
  {
    id: 'tree-07',
    title: 'Search Value in BST Iterative (JS)',
    category: 'tree',
    language: 'javascript',
    code: `class TreeNode { constructor(val, left = null, right = null) { this.val = val; this.left = left; this.right = right; } }
const root = new TreeNode(8, new TreeNode(3, new TreeNode(1), new TreeNode(6)), new TreeNode(10, null, new TreeNode(14)));
let curr = root, target = 6;
while (curr !== null && curr.val !== target) {
  curr = target < curr.val ? curr.left : curr.right;
}
console.log("Found:", curr ? curr.val : null);`,
    expectedStdoutIncludes: 'Found: 6',
    expectVisuals: { trees: true },
  },
  {
    id: 'tree-08',
    title: 'Count Leaf Nodes (C++)',
    category: 'tree',
    language: 'cpp',
    stdin: '[1,2,3,4,5]',
    code: `class Solution {
public:
    int countLeaves(TreeNode* root) {
        if (root == nullptr) return 0;
        if (!root->left && !root->right) return 1;
        int l = countLeaves(root->left);
        int r = countLeaves(root->right);
        return l + r;
    }
};`,
    expectedStdoutIncludes: 'Output: 3',
    expectVisuals: { trees: true, recursion: true, callTree: true },
  },
  {
    id: 'tree-09',
    title: 'Binary Tree Min Depth Recursion (Python)',
    category: 'tree',
    language: 'python',
    stdin: '[3,9,20,null,null,15,7]',
    code: `class Solution:
    def minDepth(self, root: TreeNode) -> int:
        if not root:
            return 0
        if not root.left:
            return 1 + self.minDepth(root.right)
        if not root.right:
            return 1 + self.minDepth(root.left)
        return 1 + min(self.minDepth(root.left), self.minDepth(root.right))`,
    expectedStdoutIncludes: 'Output: 2',
    expectVisuals: { trees: true, recursion: true, callTree: true },
  },
  {
    id: 'tree-10',
    title: 'LeetCode Has Path Sum (Java)',
    category: 'tree',
    language: 'java',
    stdin: '[5,4,8,11,null,13,4]',
    code: `class Solution {
    public boolean hasPathSum(TreeNode root) {
        return dfs(root, 26);
    }
    private boolean dfs(TreeNode node, int rem) {
        if (node == null) return false;
        rem -= node.val;
        if (node.left == null && node.right == null) return rem == 0;
        return dfs(node.left, rem) || dfs(node.right, rem);
    }
}`,
    expectedStdoutIncludes: 'Output: true',
    expectVisuals: { trees: true, recursion: true, callTree: true },
  },

  // =========================================================================
  // 6. RECURSION (10 questions)
  // =========================================================================
  {
    id: 'rec-01',
    title: 'Factorial Single-Branch Recursion (JS)',
    category: 'recursion',
    language: 'javascript',
    code: `function factorial(n) {
  if (n <= 1) return 1;
  const sub = factorial(n - 1);
  return n * sub;
}
console.log("5! =", factorial(5));`,
    expectedStdoutIncludes: '5! = 120',
    expectVisuals: { recursion: true, callTree: false },
  },
  {
    id: 'rec-02',
    title: 'Fibonacci Multi-Branch Tree (Python)',
    category: 'recursion',
    language: 'python',
    code: `def fib(n):
    if n <= 1:
        return n
    a = fib(n - 1)
    b = fib(n - 2)
    return a + b

print("fib(4) =", fib(4))`,
    expectedStdoutIncludes: 'fib(4) = 3',
    expectVisuals: { recursion: true, callTree: true },
  },
  {
    id: 'rec-03',
    title: 'Recursive Array Search Helper (JS)',
    category: 'recursion',
    language: 'javascript',
    code: `function findAllHelper(arr, index, search) {
  if (index === arr.length) return 0;
  const cnt = findAllHelper(arr, index + 1, search);
  return cnt + (arr[index] === search ? 1 : 0);
}
function findAll(arr, search) {
  return findAllHelper(arr, 0, search);
}
const arr = [10, 20, 30, 20, 50, 20, 70];
console.log("Matches:", findAll(arr, 20));`,
    expectedStdoutIncludes: 'Matches: 3',
    expectVisuals: { recursion: true, arrays: true, callTree: false },
  },
  {
    id: 'rec-04',
    title: 'Recursive Binary Search (JS)',
    category: 'recursion',
    language: 'javascript',
    code: `function bsearch(nums, left, right, target) {
  if (left > right) return -1;
  const mid = Math.floor((left + right) / 2);
  if (nums[mid] === target) return mid;
  if (nums[mid] < target) return bsearch(nums, mid + 1, right, target);
  return bsearch(nums, left, mid - 1, target);
}
const nums = [2, 5, 8, 12, 16, 23, 38];
console.log("Idx:", bsearch(nums, 0, nums.length - 1, 23));`,
    expectedStdoutIncludes: 'Idx: 5',
    expectVisuals: { recursion: true, arrays: true },
  },
  {
    id: 'rec-05',
    title: 'Recursive Power FastPow (Python)',
    category: 'recursion',
    language: 'python',
    code: `def fast_pow(base, exp):
    if exp == 0:
        return 1
    half = fast_pow(base, exp // 2)
    return half * half * (base if exp % 2 == 1 else 1)

print("2^6 =", fast_pow(2, 6))`,
    expectedStdoutIncludes: '2^6 = 64',
    expectVisuals: { recursion: true, callTree: false },
  },
  {
    id: 'rec-06',
    title: 'Tower of Hanoi Multi-Branch (JS)',
    category: 'recursion',
    language: 'javascript',
    code: `let moves = 0;
function hanoi(n, src, aux, dst) {
  if (n === 0) return;
  hanoi(n - 1, src, dst, aux);
  moves++;
  hanoi(n - 1, aux, src, dst);
}
hanoi(3, "A", "B", "C");
console.log("Moves:", moves);`,
    expectedStdoutIncludes: 'Moves: 7',
    expectVisuals: { recursion: true, callTree: true },
  },
  {
    id: 'rec-07',
    title: 'Recursive Array Sum (C++)',
    category: 'recursion',
    language: 'cpp',
    code: `#include <iostream>
using namespace std;
int sumArr(int nums[], int n) {
    if (n == 0) return 0;
    return nums[n - 1] + sumArr(nums, n - 1);
}
int main() {
    int nums[] = {4, 8, 12, 16};
    cout << "Sum: " << sumArr(nums, 4) << "\\n";
    return 0;
}`,
    expectedStdoutIncludes: 'Sum: 40',
    expectVisuals: { recursion: true, arrays: true },
  },
  {
    id: 'rec-08',
    title: 'Climb Stairs Multi-Branch Tree (C++)',
    category: 'recursion',
    language: 'cpp',
    code: `#include <iostream>
using namespace std;
int climb(int n) {
    if (n <= 1) return 1;
    int one = climb(n - 1);
    int two = climb(n - 2);
    return one + two;
}
int main() {
    cout << "Ways: " << climb(4) << "\\n";
    return 0;
}`,
    expectedStdoutIncludes: 'Ways: 5',
    expectVisuals: { recursion: true, callTree: true },
  },
  {
    id: 'rec-09',
    title: 'Recursive Sum of Digits (Java)',
    category: 'recursion',
    language: 'java',
    code: `public class Main {
    static int digitSum(int n) {
        if (n == 0) return 0;
        return (n % 10) + digitSum(n / 10);
    }
    public static void main(String[] args) {
        System.out.println("DigitSum=" + digitSum(4729));
    }
}`,
    expectedStdoutIncludes: 'DigitSum=22',
    expectVisuals: { recursion: true, callTree: false },
  },
  {
    id: 'rec-10',
    title: 'Subset Sum Decision Branch Tree (Python)',
    category: 'recursion',
    language: 'python',
    questionType: 'recursion',
    code: `nums = [2, 3, 5]
def ways(i, rem):
    if rem == 0:
        return 1
    if rem < 0 or i == len(nums):
        return 0
    take = ways(i + 1, rem - nums[i])
    skip = ways(i + 1, rem)
    return take + skip

print("Ways:", ways(0, 5))`,
    expectedStdoutIncludes: 'Ways: 2',
    expectVisuals: { recursion: true, callTree: true },
  },

  // =========================================================================
  // 7. MATH (10 questions)
  // =========================================================================
  {
    id: 'math-01',
    title: 'Euclidean GCD (JS)',
    category: 'math',
    language: 'javascript',
    code: `function gcd(a, b) {
  while (b !== 0) {
    const rem = a % b;
    a = b;
    b = rem;
  }
  return a;
}
console.log("GCD =", gcd(48, 18));`,
    expectedStdoutIncludes: 'GCD = 6',
    expectVisuals: { math: true },
  },
  {
    id: 'math-02',
    title: 'Palindrome Number Digit Breakdown (Python)',
    category: 'math',
    language: 'python',
    code: `x = 12321
orig = x
rev = 0
while x > 0:
    digit = x % 10
    rev = rev * 10 + digit
    x = x // 10
is_pal = orig == rev
print("Palindrome:", is_pal)`,
    expectedStdoutIncludes: 'Palindrome: True',
    expectVisuals: { math: true },
  },
  {
    id: 'math-03',
    title: 'Fast Modular Power Binary Exp (C++)',
    category: 'math',
    language: 'cpp',
    code: `#include <iostream>
using namespace std;
int main() {
    long long base = 3, exp = 13, mod = 1000000007, res = 1;
    while (exp > 0) {
        if (exp & 1) res = (res * base) % mod;
        base = (base * base) % mod;
        exp >>= 1;
    }
    cout << "Result: " << res << "\\n";
    return 0;
}`,
    expectedStdoutIncludes: 'Result: 1594323',
    expectVisuals: { math: true },
  },
  {
    id: 'math-04',
    title: 'Sieve of Eratosthenes Primes Grid (JS)',
    category: 'math',
    language: 'javascript',
    code: `const n = 20;
const isPrime = new Array(n + 1).fill(true);
isPrime[0] = false;
isPrime[1] = false;
for (let p = 2; p * p <= n; p++) {
  if (isPrime[p]) {
    for (let m = p * p; m <= n; m += p) isPrime[m] = false;
  }
}
console.log("Prime 19:", isPrime[19]);`,
    expectedStdoutIncludes: 'Prime 19: true',
    expectVisuals: { math: true },
  },
  {
    id: 'math-05',
    title: 'Armstrong Number Check (JS)',
    category: 'math',
    language: 'javascript',
    code: `let num = 153, orig = num, total = 0;
while (num > 0) {
  const digit = num % 10;
  total += digit * digit * digit;
  num = Math.floor(num / 10);
}
console.log("Armstrong:", total === orig);`,
    expectedStdoutIncludes: 'Armstrong: true',
    expectVisuals: { math: true },
  },
  {
    id: 'math-06',
    title: 'Count Set Bits Brian Kernighan (Python)',
    category: 'math',
    language: 'python',
    code: `n = 29
bits = 0
while n > 0:
    n = n & (n - 1)
    bits += 1
print("Set bits:", bits)`,
    expectedStdoutIncludes: 'Set bits: 4',
    expectVisuals: { math: true },
  },
  {
    id: 'math-07',
    title: 'LCM via Euclidean Division (C)',
    category: 'math',
    language: 'c',
    code: `#include <stdio.h>
int main() {
    int x = 12, y = 18;
    int a = x, b = y;
    while (b != 0) {
        int rem = a % b;
        a = b;
        b = rem;
    }
    int lcm = (x / a) * y;
    printf("LCM: %d\\n", lcm);
    return 0;
}`,
    expectedStdoutIncludes: 'LCM: 36',
    expectVisuals: { math: true },
  },
  {
    id: 'math-08',
    title: 'Factorial Trailing Zeroes (Java)',
    category: 'math',
    language: 'java',
    code: `public class Main {
    public static void main(String[] args) {
        int n = 100;
        int count = 0;
        while (n >= 5) {
            n /= 5;
            count += n;
        }
        System.out.println("Zeroes: " + count);
    }
}`,
    expectedStdoutIncludes: 'Zeroes: 24',
    expectVisuals: { math: true },
  },
  {
    id: 'math-09',
    title: 'Reverse Integer Digits (JS)',
    category: 'math',
    language: 'javascript',
    questionType: 'math',
    code: `let x = 4921, rev = 0;
while (x > 0) {
  const d = x % 10;
  rev = rev * 10 + d;
  x = Math.floor(x / 10);
}
console.log("Reversed:", rev);`,
    expectedStdoutIncludes: 'Reversed: 1294',
    expectVisuals: { math: true },
  },
  {
    id: 'math-10',
    title: 'Happy Number Sum of Squares (Python)',
    category: 'math',
    language: 'python',
    questionType: 'math',
    code: `n = 19
steps = 0
while n != 1 and steps < 20:
    s = 0
    tmp = n
    while tmp > 0:
        d = tmp % 10
        s += d * d
        tmp //= 10
    n = s
    steps += 1
print("Happy:", n == 1)`,
    expectedStdoutIncludes: 'Happy: True',
    expectVisuals: { math: true },
  },

  // =========================================================================
  // 8. STRING (10 questions)
  // =========================================================================
  {
    id: 'str-01',
    title: 'Palindrome Check Two Pointers (JS)',
    category: 'string',
    language: 'javascript',
    code: `function isPal(s) {
  let left = 0, right = s.length - 1;
  while (left < right) {
    if (s[left] !== s[right]) return false;
    left++;
    right--;
  }
  return true;
}
console.log("Pal:", isPal("racecar"));`,
    expectedStdoutIncludes: 'Pal: true',
    expectVisuals: { strings: true },
  },
  {
    id: 'str-02',
    title: 'Longest Unique Substring Sliding Window (Python)',
    category: 'string',
    language: 'python',
    questionType: 'string',
    code: `s = "abcabcbb"
seen = {}
left = 0
best = 0
for right in range(len(s)):
    ch = s[right]
    if ch in seen and seen[ch] >= left:
        left = seen[ch] + 1
    seen[ch] = right
    if right - left + 1 > best:
        best = right - left + 1
print("Longest:", best)`,
    expectedStdoutIncludes: 'Longest: 3',
    expectVisuals: { strings: true },
  },
  {
    id: 'str-03',
    title: 'Backspace String Compare Stack + String (C++)',
    category: 'string',
    language: 'cpp',
    stdin: 'ab#c\nad#c',
    code: `class Solution {
public:
    bool backspaceCompare(string s, string t) {
        return removeBackSpace(s) == removeBackSpace(t);
    }

    string removeBackSpace(string str) {
        string sb = "";
        for (char ch : str) {
            if (ch != '#') {
                sb.push_back(ch);
            } else if (sb.length() > 0) {
                sb.pop_back();
            }
        }
        return sb;
    }
};`,
    expectedStdoutIncludes: 'Output: true',
    expectVisuals: { strings: true, stacks: true },
  },
  {
    id: 'str-04',
    title: 'Count Vowels Range-For String (JS)',
    category: 'string',
    language: 'javascript',
    code: `const word = "education";
let vowels = 0;
for (const ch of word) {
  if ("aeiou".includes(ch)) vowels++;
}
console.log("Vowels:", vowels);`,
    expectedStdoutIncludes: 'Vowels: 5',
    expectVisuals: { strings: true },
  },
  {
    id: 'str-05',
    title: 'Is Subsequence Two Pointers (Python)',
    category: 'string',
    language: 'python',
    code: `s = "ace"
t = "abcde"
i = 0
j = 0
while i < len(s) and j < len(t):
    if s[i] == t[j]:
        i += 1
    j += 1
print("Subseq:", i == len(s))`,
    expectedStdoutIncludes: 'Subseq: True',
    expectVisuals: { strings: true },
  },
  {
    id: 'str-06',
    title: 'First Unique Character Scan (JS)',
    category: 'string',
    language: 'javascript',
    questionType: 'string',
    code: `const s = "leetcode";
let idx = -1;
for (let i = 0; i < s.length; i++) {
  if (s.indexOf(s[i]) === s.lastIndexOf(s[i])) {
    idx = i;
    break;
  }
}
console.log("FirstIdx:", idx);`,
    expectedStdoutIncludes: 'FirstIdx: 0',
    expectVisuals: { strings: true },
  },
  {
    id: 'str-07',
    title: 'In-Place String Reversal C Char Array (C)',
    category: 'string',
    language: 'c',
    questionType: 'string',
    code: `#include <stdio.h>
#include <string.h>
int main() {
    char s[] = "hello";
    int left = 0, right = (int)strlen(s) - 1;
    while (left < right) {
        char tmp = s[left];
        s[left] = s[right];
        s[right] = tmp;
        left++;
        right--;
    }
    printf("Rev: %s\\n", s);
    return 0;
}`,
    expectedStdoutIncludes: 'Rev: olleh',
    expectVisuals: { strings: true },
  },
  {
    id: 'str-08',
    title: 'Valid Anagram Two-Pass String (C++)',
    category: 'string',
    language: 'cpp',
    questionType: 'string',
    code: `#include <iostream>
#include <string>
using namespace std;
int main() {
    string s = "anagram";
    string t = "nagaram";
    int cnt[26] = {0};
    for (int i = 0; i < (int)s.size(); i++) {
        cnt[s[i] - 'a']++;
        cnt[t[i] - 'a']--;
    }
    bool ok = true;
    for (int i = 0; i < 26; i++) if (cnt[i] != 0) ok = false;
    cout << "Anagram: " << ok << "\\n";
    return 0;
}`,
    expectedStdoutIncludes: 'Anagram: 1',
    expectVisuals: { strings: true },
  },
  {
    id: 'str-09',
    title: 'Length of Last Word Scan (Java)',
    category: 'string',
    language: 'java',
    questionType: 'string',
    code: `public class Main {
    public static void main(String[] args) {
        String s = "fly me to moon";
        int len = 0;
        for (int i = s.length() - 1; i >= 0; i--) {
            if (s.charAt(i) == ' ') {
                if (len > 0) break;
            } else {
                len++;
            }
        }
        System.out.println("LastLen: " + len);
    }
}`,
    expectedStdoutIncludes: 'LastLen: 4',
    expectVisuals: { strings: true },
  },
  {
    id: 'str-10',
    title: 'Find First Needle in Haystack (Python)',
    category: 'string',
    language: 'python',
    code: `haystack = "sadbutsad"
needle = "but"
found = -1
for i in range(len(haystack) - len(needle) + 1):
    if haystack[i:i + len(needle)] == needle:
        found = i
        break
print("Found:", found)`,
    expectedStdoutIncludes: 'Found: 3',
    expectVisuals: { strings: true },
  },
];
