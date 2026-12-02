import type { SupportedLanguage } from '../types/trace';

export const STARTER_CODE: Record<SupportedLanguage, string> = {
  javascript: `// Paste your JavaScript code (or LeetCode Solution) here
function solve(nums) {
  for (let i = 0; i < nums.length; i++) {
    console.log(nums[i]);
  }
}

solve([10, 20, 30, 40]);
`,
  python: `# Paste your Python code (or LeetCode class Solution) here
def solve(nums):
    for i in range(len(nums)):
        print(nums[i])

solve([10, 20, 30, 40])
`,
  cpp: `// Paste your C++ code (or LeetCode class Solution) here
#include <iostream>
using namespace std;

int main() {
    int nums[] = {10, 20, 30, 40};
    int n = 4;
    for (int i = 0; i < n; i++) {
        cout << nums[i] << " ";
    }
    return 0;
}
`,
  c: `// Paste your C code here
#include <stdio.h>

int main() {
    int nums[] = {10, 20, 30, 40};
    int n = 4;
    for (int i = 0; i < n; i++) {
        printf("%d ", nums[i]);
    }
    return 0;
}
`,
  java: `// Paste your Java code (or LeetCode class Solution) here
public class Main {
    public static void main(String[] args) {
        int[] nums = {10, 20, 30, 40};
        for (int i = 0; i < nums.length; i++) {
            System.out.println(nums[i]);
        }
    }
}
`,
};

