import { router } from 'expo-router';

import { MyListsView } from '@/components/my-lists-view';
import { useSession } from '@/hooks/use-session';
import { useShoppingLists } from '@/hooks/use-shopping-lists';

function openNewList() {
  router.push('/lists/new');
}

export default function MyListsScreen() {
  const { userId } = useSession();
  // Keyed by user, so another account never starts with this one's lists.
  return <MyLists key={userId} userId={userId} />;
}

function MyLists({ userId }: { userId: string | null }) {
  const { state, lists, reload } = useShoppingLists(userId);

  return <MyListsView state={state} lists={lists} onRetry={reload} onNewList={openNewList} />;
}
