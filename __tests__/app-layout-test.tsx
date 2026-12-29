import { render } from '@testing-library/react-native';

import AppLayout from '@/app/(app)/_layout';

const mockStop = jest.fn<void, [userId: string]>();
const mockStart = jest.fn((userId: string) => () => mockStop(userId));
let mockUserId: string | null = null;

jest.mock('@/hooks/use-session', () => ({ useSession: () => ({ userId: mockUserId }) }));

jest.mock('@/lib/mark-sender', () => ({ startMarkSender: (userId: string) => mockStart(userId) }));

// Only the sender is tested here; the tabs need a navigator.
jest.mock('@/components/app-tabs', () => ({ __esModule: true, default: () => null }));

beforeEach(() => {
  mockStart.mockClear();
  mockStop.mockClear();
});

test('marks are sent for the signed-in user, until another one or none is signed in', async () => {
  mockUserId = 'user-1';
  const { rerender, unmount } = await render(<AppLayout />);
  expect(mockStart.mock.calls).toEqual([['user-1']]);
  expect(mockStop).not.toHaveBeenCalled();

  mockUserId = 'user-2';
  await rerender(<AppLayout />);
  expect(mockStart.mock.calls).toEqual([['user-1'], ['user-2']]);
  expect(mockStop.mock.calls).toEqual([['user-1']]);

  await unmount();
  expect(mockStop.mock.calls).toEqual([['user-1'], ['user-2']]);
});

test('nothing is sent for a user whose id is unknown', async () => {
  mockUserId = null;
  await render(<AppLayout />);

  expect(mockStart).not.toHaveBeenCalled();
});
