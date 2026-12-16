import React from 'react';
import HomePage from '@/pages/HomePage';
import OrdersPage from '@/pages/OrdersPage';
import AnalyticsPage from '@/pages/AnalyticsPage';
import MessagesPage from '@/pages/MessagesPage';
import MorePage from '@/pages/MorePage';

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
