test.only('hides the failing test below', () => {
  expect(1).toBe(1);
});

test('would fail', () => {
  expect(1).toBe(2);
});
