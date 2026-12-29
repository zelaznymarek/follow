import { useEffect } from 'react';

import AppTabs from '@/components/app-tabs';
import { useSession } from '@/hooks/use-session';
import { startMarkSender } from '@/lib/mark-sender';

export default function AppLayout() {
  const { userId } = useSession();

  useEffect(() => {
    if (userId) {
      return startMarkSender(userId);
    }
  }, [userId]);

  return <AppTabs />;
}
