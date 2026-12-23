import React from 'react';
import HomePage from '@/pages/HomePage';

const OrdersPage = React.lazy(() => import('@/pages/OrdersPage'));
const AnalyticsPage = React.lazy(() => import('@/pages/AnalyticsPage'));
const MessagesPage = React.lazy(() => import('@/pages/MessagesPage'));
const MorePage = React.lazy(() => import('@/pages/MorePage'));

export { HomePage, OrdersPage, AnalyticsPage, MessagesPage, MorePage };

export function renderMainTabScreen(pathname: string): React.ReactNode {
  switch (pathname) {
    case '/orders':
      return <OrdersPage />;
    case '/analytics':
      return <AnalyticsPage />;
    case '/messages':
      return <MessagesPage />;
    case '/more':
      return <MorePage />;
    case '/':
    default:
      return <HomePage />;
  }
}
