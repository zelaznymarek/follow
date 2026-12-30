import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOOK = path.resolve(__dirname, '../.claude/hooks/end-of-turn-tests.sh');

// Records each start and answers with the exit code in jest-exit, so the real Jest never starts itself.
const JEST_STUB = `#!/bin/sh
echo run >> "$(dirname "$0")/runs"
code=$(cat "$(dirname "$0")/jest-exit")
[ "$code" = 0 ] || echo "● shows the route › wrong order"
exit "$code"
`;

let temp: string;
let repo: string;
let bin: string;

// Git variables from an outer git command would point the hook at the real repository.
const env = (): NodeJS.ProcessEnv => ({
  ...(Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
  ) as NodeJS.ProcessEnv),
  END_OF_TURN_STATE_DIR: path.join(temp, 'state'),
});

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
    cwd: repo,
    env: env(),
  });

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};

const jestAnswers = (code: 0 | 1) => fs.writeFileSync(path.join(bin, 'jest-exit'), String(code));

const jestRuns = () => {
  const log = path.join(bin, 'runs');
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').length : 0;
};

const endTurn = (payload: string = JSON.stringify({ cwd: repo, stop_hook_active: false })) => {
  const { status, stdout, stderr } = spawnSync(HOOK, {
    cwd: repo,
    env: env(),
    input: payload,
    encoding: 'utf8',
  });
  return { status, stdout, stderr };
};

const endTurnAfterRetry = () => endTurn(JSON.stringify({ cwd: repo, stop_hook_active: true }));

const SILENT_PASS = { status: 0, stdout: '', stderr: '' };

beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'end-of-turn-'));
  repo = path.join(temp, 'repo');
  bin = path.join(repo, 'node_modules/.bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'jest'), JEST_STUB, { mode: 0o755 });
  write('.gitignore', 'node_modules/\n');
  write('src/route.ts', 'export const route = 1;\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
});

afterEach(() => fs.rmSync(temp, { recursive: true, force: true }));

test('a failing suite sends the agent back with the output', () => {
  jestAnswers(1);
  const result = endTurn();
  expect(result.status).toBe(2);
  expect(result.stderr).toContain('shows the route › wrong order');
});

test('a passing suite ends the turn without output', () => {
  jestAnswers(0);
  expect(endTurn()).toEqual(SILENT_PASS);
  expect(jestRuns()).toBe(1);
});

test('nothing changed since the last green run: Jest is not started', () => {
  jestAnswers(0);
  endTurn();
  expect(endTurn()).toEqual(SILENT_PASS);
  expect(jestRuns()).toBe(1);
});

test.each([
  ['an edited source file', 'src/route.ts'],
  ['a new untracked test', '__tests__/new-test.ts'],
])('%s starts Jest again', (_name, file) => {
  jestAnswers(0);
  endTurn();
  write(file, 'export const changed = 2;\n');
  endTurn();
  expect(jestRuns()).toBe(2);
});

test('a second edit to the same untracked file starts Jest again', () => {
  jestAnswers(0);
  write('__tests__/new-test.ts', 'one');
  endTurn();
  write('__tests__/new-test.ts', 'two');
  endTurn();
  expect(jestRuns()).toBe(2);
});

test('a change outside the code does not start Jest', () => {
  jestAnswers(0);
  endTurn();
  write('context/notes.md', 'notes\n');
  expect(endTurn()).toEqual(SILENT_PASS);
  expect(jestRuns()).toBe(1);
});

test('a red suite is not remembered as checked', () => {
  jestAnswers(1);
  endTurn();
  expect(endTurn().status).toBe(2);
  expect(jestRuns()).toBe(2);
});

test('still red after one retry: the turn ends and the user is told', () => {
  jestAnswers(1);
  const result = endTurnAfterRetry();
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).systemMessage).toContain('Jest fails');
});

test('fixed on the retry: the turn ends without a message', () => {
  jestAnswers(1);
  endTurn();
  jestAnswers(0);
  expect(endTurnAfterRetry()).toEqual(SILENT_PASS);
});

test.each(['', '{}', 'not json'])('payload %p: checks the current folder', (payload) => {
  jestAnswers(1);
  expect(endTurn(payload).status).toBe(2);
});

test('missing Jest is reported, not passed', () => {
  fs.rmSync(path.join(bin, 'jest'));
  const result = endTurn();
  expect(result.status).toBe(2);
  expect(result.stderr).toContain('Jest is not installed');
});
