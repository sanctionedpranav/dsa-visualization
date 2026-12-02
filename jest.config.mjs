/** @type {import('jest').Config} */
const tsJestTransform = [
  'ts-jest',
  {
    useESM: true,
    tsconfig: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      jsx: 'react-jsx',
      esModuleInterop: true,
      allowImportingTsExtensions: true,
      strict: true,
      skipLibCheck: true,
    },
  },
];

const sharedConfig = {
  extensionsToTreatAsEsm: ['.ts', '.tsx'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.tsx?$': tsJestTransform,
  },
};

export default {
  projects: [
    {
      ...sharedConfig,
      displayName: 'unit-and-regression',
      testEnvironment: 'node',
      testMatch: [
        '<rootDir>/tests/unit/**/*.test.ts',
        '<rootDir>/tests/regression/**/*.test.ts',
        '<rootDir>/tests/questions/**/*.test.ts',
        '<rootDir>/tests/visual-placement.test.ts',
      ],
    },
    {
      ...sharedConfig,
      displayName: 'ui-components',
      testEnvironment: 'jsdom',
      setupFilesAfterEnv: ['<rootDir>/tests/jest.setup.ts'],
      moduleNameMapper: {
        ...sharedConfig.moduleNameMapper,
        '^@monaco-editor/react$': '<rootDir>/tests/mocks/monacoEditorMock.tsx',
      },
      testMatch: [
        '<rootDir>/tests/features/**/*.test.tsx',
        '<rootDir>/tests/unit/**/*.test.tsx',
        '<rootDir>/tests/regression/**/*.test.tsx',
      ],
    },
  ],
};
