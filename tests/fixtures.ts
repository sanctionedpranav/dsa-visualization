import type { SupportedLanguage } from '../client/types/trace';

export interface CodePreset {
  id: string;
  label: string;
  category: 'Array' | 'Linked List' | 'Stack' | 'Queue' | 'Tree' | 'Recursion' | 'Math';
  language: SupportedLanguage;
  code: string;
}

export const PRESETS: CodePreset[] = [
  {
    id: 'js-bubble-sort',
    label: 'Bubble Sort (JS)',
    category: 'Array',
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

const arr = [64, 34, 25, 12, 22, 11, 90];
console.log("Before:", arr.join(", "));
bubbleSort(arr);
console.log("Sorted:", arr.join(", "));`,
  },
  {
    id: 'js-binary-search',
    label: 'Binary Search (JS)',
    category: 'Array',
    language: 'javascript',
    code: `function binarySearch(nums, target) {
  let left = 0;
  let right = nums.length - 1;
  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    if (nums[mid] === target) {
      console.log("Found target at index", mid);
      return mid;
    } else if (nums[mid] < target) {
      left = mid + 1;
    } else {
      right = mid - 1;
    }
  }
  return -1;
}

const nums = [3, 8, 14, 21, 29, 35, 42, 57, 68];
const target = 42;
binarySearch(nums, target);`,
  },
  {
    id: 'js-reverse-list',
    label: 'Reverse Linked List (JS)',
    category: 'Linked List',
    language: 'javascript',
    code: `class ListNode {
  constructor(val, next = null) {
    this.val = val;
    this.next = next;
  }
}

const head = new ListNode(10, new ListNode(20, new ListNode(30, new ListNode(40))));
let prev = null;
let curr = head;

while (curr !== null) {
  const nextTemp = curr.next;
  curr.next = prev;
  prev = curr;
  curr = nextTemp;
}

console.log("New head:", prev.val);`,
  },
  {
    id: 'js-valid-parens',
    label: 'Valid Parentheses Stack (JS)',
    category: 'Stack',
    language: 'javascript',
    code: `function isValid(s) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '[' || ch === '{') {
      stack.push(ch);
    } else {
      const top = stack.pop();
      if (top !== pairs[ch]) return false;
    }
  }
  return stack.length === 0;
}

console.log("Valid:", isValid("({[]})"));`,
  },
  {
    id: 'js-queue-sim',
    label: 'FIFO Task Queue (JS)',
    category: 'Queue',
    language: 'javascript',
    code: `const queue = [10, 20, 30];
console.log("Initial queue");

queue.push(40);
queue.push(50);

while (queue.length > 0) {
  const served = queue.shift();
  console.log("Served:", served);
}`,
  },
  {
    id: 'js-factorial-rec',
    label: 'Factorial Recursion (JS)',
    category: 'Recursion',
    language: 'javascript',
    code: `function factorial(n) {
  if (n <= 1) {
    return 1;
  }
  const sub = factorial(n - 1);
  return n * sub;
}

const ans = factorial(5);
console.log("5! =", ans);`,
  },
  {
    id: 'js-bst-dfs',
    label: 'Binary Tree DFS (JS)',
    category: 'Tree',
    language: 'javascript',
    code: `class TreeNode {
  constructor(val, left = null, right = null) {
    this.val = val;
    this.left = left;
    this.right = right;
  }
}

const root = new TreeNode(
  50,
  new TreeNode(30, new TreeNode(20), new TreeNode(40)),
  new TreeNode(70, new TreeNode(60), new TreeNode(80))
);

function inorder(node) {
  if (!node) return;
  inorder(node.left);
  console.log("Visit:", node.val);
  inorder(node.right);
}

inorder(root);`,
  },
  {
    id: 'py-insertion-sort',
    label: 'Insertion Sort (Python)',
    category: 'Array',
    language: 'python',
    code: `arr = [29, 10, 14, 37, 13, 25]
n = len(arr)

for i in range(1, n):
    key = arr[i]
    j = i - 1
    while j >= 0 and arr[j] > key:
        arr[j + 1] = arr[j]
        j -= 1
    arr[j + 1] = key

print("Sorted:", arr)`,
  },
  {
    id: 'py-stack-eval',
    label: 'Stack Push & Pop (Python)',
    category: 'Stack',
    language: 'python',
    code: `stack = []
for val in [10, 20, 30, 40]:
    stack.append(val)

while stack:
    top = stack.pop()
    print("Popped:", top)`,
  },
  {
    id: 'py-rec-fib',
    label: 'Fibonacci Recursion (Python)',
    category: 'Recursion',
    language: 'python',
    code: `def fib(n):
    if n <= 1:
        return n
    a = fib(n - 1)
    b = fib(n - 2)
    return a + b

print("fib(4) =", fib(4))`,
  },
  {
    id: 'cpp-selection-sort',
    label: 'Selection Sort (C++)',
    category: 'Array',
    language: 'cpp',
    code: `#include <iostream>
using namespace std;

void selectionSort(int nums[], int n) {
    for (int i = 0; i < n - 1; i++) {
        int minIndex = i;
        for (int j = i + 1; j < n; j++) {
            if (nums[j] < nums[minIndex]) {
                minIndex = j;
            }
        }
        int temp = nums[i];
        nums[i] = nums[minIndex];
        nums[minIndex] = temp;
    }
}

int main() {
    int nums[] = {10, 50, 30, 20, 40, 70};
    int n = sizeof(nums) / sizeof(nums[0]);
    selectionSort(nums, n);
    for (int ele : nums) cout << ele << " ";
    return 0;
}`,
  },
  {
    id: 'cpp-linked-list',
    label: 'Reverse Linked List (C++)',
    category: 'Linked List',
    language: 'cpp',
    code: `#include <iostream>

struct ListNode {
    int val;
    ListNode* next;
};

int main() {
    ListNode* n4 = new ListNode{40, nullptr};
    ListNode* n3 = new ListNode{30, n4};
    ListNode* n2 = new ListNode{20, n3};
    ListNode* head = new ListNode{10, n2};

    ListNode* prev = nullptr;
    ListNode* curr = head;
    while (curr != nullptr) {
        ListNode* nextTmp = curr->next;
        curr->next = prev;
        prev = curr;
        curr = nextTmp;
    }

    std::cout << "Reversed head: " << prev->val << "\\n";
    return 0;
}`,
  },
  {
    id: 'cpp-stack-queue',
    label: 'Stack & Queue (C++)',
    category: 'Stack',
    language: 'cpp',
    code: `#include <iostream>
#include <stack>
#include <queue>
using namespace std;

int main() {
    stack<int> st;
    queue<int> q;

    for (int x : {10, 20, 30, 40}) {
        st.push(x);
        q.push(x);
    }

    while (!st.empty()) {
        cout << "Pop: " << st.top() << " | Dequeue: " << q.front() << "\\n";
        st.pop();
        q.pop();
    }
    return 0;
}`,
  },
  {
    id: 'cpp-leetcode-maxdepth',
    label: 'LeetCode Max Depth Tree (C++)',
    category: 'Tree',
    language: 'cpp',
    code: `/**
 * Definition for a binary tree node.
 * struct TreeNode {
 *     int val;
 *     TreeNode *left;
 *     TreeNode *right;
 * };
 */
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
};`,
  },
  {
    id: 'c-bubble-sort',
    label: 'Bubble Sort (C)',
    category: 'Array',
    language: 'c',
    code: `#include <stdio.h>

int main() {
    int arr[6] = {38, 12, 45, 7, 29, 19};
    int n = 6;

    for (int i = 0; i < n - 1; i++) {
        for (int j = 0; j < n - i - 1; j++) {
            if (arr[j] > arr[j + 1]) {
                int tmp = arr[j];
                arr[j] = arr[j + 1];
                arr[j + 1] = tmp;
            }
        }
    }

    for (int i = 0; i < n; i++) {
        printf("%d ", arr[i]);
    }
    printf("\\n");
    return 0;
}`,
  },
  {
    id: 'java-binary-search',
    label: 'Binary Search (Java)',
    category: 'Array',
    language: 'java',
    code: `public class Main {
    public static void main(String[] args) {
        int[] arr = {4, 11, 18, 25, 33, 47, 59, 72};
        int target = 33;
        int left = 0;
        int right = arr.length - 1;

        while (left <= right) {
            int mid = left + (right - left) / 2;
            if (arr[mid] == target) {
                System.out.println("Found at index " + mid);
                break;
            } else if (arr[mid] < target) {
                left = mid + 1;
            } else {
                right = mid - 1;
            }
        }
    }
}`,
  },
  {
    id: 'java-leetcode-list',
    label: 'LeetCode Reverse List (Java)',
    category: 'Linked List',
    language: 'java',
    code: `/**
 * Definition for singly-linked list.
 * public class ListNode { int val; ListNode next; }
 */
class Solution {
    public ListNode reverseList(ListNode head) {
        ListNode prev = null;
        ListNode curr = head;
        while (curr != null) {
            ListNode nextTemp = curr.next;
            curr.next = prev;
            prev = curr;
            curr = nextTemp;
        }
        return prev;
    }
}`,
  },
  {
    id: 'js-math-gcd',
    label: 'Euclidean GCD (JS)',
    category: 'Math',
    language: 'javascript',
    code: `function gcd(a, b) {
  while (b !== 0) {
    const rem = a % b;
    a = b;
    b = rem;
  }
  return a;
}

const ans = gcd(48, 18);
console.log("GCD =", ans);`,
  },
  {
    id: 'py-math-palindrome',
    label: 'Palindrome Number (Python)',
    category: 'Math',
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
  },
  {
    id: 'cpp-math-fastpow',
    label: 'Fast Modular Power (C++)',
    category: 'Math',
    language: 'cpp',
    code: `#include <iostream>
using namespace std;

int main() {
    long long base = 3;
    long long exp = 13;
    long long mod = 1000000007;
    long long res = 1;

    while (exp > 0) {
        if (exp & 1) {
            res = (res * base) % mod;
        }
        base = (base * base) % mod;
        exp >>= 1;
    }

    cout << "Result: " << res << "\\n";
    return 0;
}`,
  },
  {
    id: 'js-math-sieve',
    label: 'Sieve of Eratosthenes (JS)',
    category: 'Math',
    language: 'javascript',
    code: `const n = 20;
const isPrime = new Array(n + 1).fill(true);
isPrime[0] = false;
isPrime[1] = false;

for (let p = 2; p * p <= n; p++) {
  if (isPrime[p]) {
    for (let m = p * p; m <= n; m += p) {
      isPrime[m] = false;
    }
  }
}

console.log("Primes up to 20 ready");`,
  },
];
