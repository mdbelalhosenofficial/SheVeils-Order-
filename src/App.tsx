import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Layout } from '@/components/Layout';

const LoginPage = lazy(() => import('@/pages/LoginPage'));
const NewOrderPage = lazy(() => import('@/pages/NewOrderPage'));
const OrdersPage = lazy(() => import('@/pages/OrdersPage'));
const AnalyticsPage = lazy(() => import('@/pages/AnalyticsPage'));
const MessagesPage = lazy(() => import('@/pages/MessagesPage'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));

const PageSkeleton: React.FC = () => (
  <div className="space-y-3 py-2">
    <div className="h-24 rounded-2xl bg-[var(--surface)] border border-[var(--border)] animate-pulse" />
    <div className="h-44 rounded-2xl bg-[var(--surface)] border border-[var(--border)] animate-pulse" />
    <div className="h-32 rounded-2xl bg-[var(--surface)] border border-[var(--border)] animate-pulse" />
  </div>
);

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, staff, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-full p-4 max-w-5xl mx-auto">
        <PageSkeleton />
      </div>
    );
  }

  if (!user || !staff) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

export default function App() {
  return (
    <Suspense
      fallback={
        <div className="min-h-full p-4 max-w-5xl mx-auto">
          <PageSkeleton />
        </div>
      }
    >
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route
            path="/"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <NewOrderPage />
              </Suspense>
            }
          />
          <Route
            path="/orders"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <OrdersPage />
              </Suspense>
            }
          />
          <Route
            path="/analytics"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <AnalyticsPage />
              </Suspense>
            }
          />
          <Route
            path="/messages"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <MessagesPage />
              </Suspense>
            }
          />
          <Route
            path="/settings"
            element={
              <Suspense fallback={<PageSkeleton />}>
                <SettingsPage />
              </Suspense>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
