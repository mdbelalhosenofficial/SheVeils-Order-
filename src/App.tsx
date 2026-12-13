import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Layout } from '@/components/Layout';
import LoginPage from '@/pages/LoginPage';
import HomePage from '@/pages/HomePage';

const loadNewOrderPage = () => import('@/pages/NewOrderPage');
const loadOrdersPage = () => import('@/pages/OrdersPage');
const loadAnalyticsPage = () => import('@/pages/AnalyticsPage');
const loadMessagesPage = () => import('@/pages/MessagesPage');
const loadSettingsPage = () => import('@/pages/SettingsPage');

const NewOrderPage = lazy(loadNewOrderPage);
const OrdersPage = lazy(loadOrdersPage);
const AnalyticsPage = lazy(loadAnalyticsPage);
const MessagesPage = lazy(loadMessagesPage);
const SettingsPage = lazy(loadSettingsPage);

export function preloadRouteModule(path: string): void {
  if (path === '/new') void loadNewOrderPage();
  else if (path === '/orders') void loadOrdersPage();
  else if (path === '/analytics') void loadAnalyticsPage();
  else if (path === '/messages') void loadMessagesPage();
  else if (path === '/settings') void loadSettingsPage();
}

let routesPreloaded = false;
export function preloadAllRouteModules(): void {
  if (routesPreloaded) return;
  routesPreloaded = true;
  void loadOrdersPage();
  void loadNewOrderPage();
  void loadAnalyticsPage();
  void loadMessagesPage();
  void loadSettingsPage();
}

const PageSkeleton: React.FC = () => (
  <div className="space-y-3 py-2">
    <div className="h-24 rounded-3xl glass-card animate-pulse" />
    <div className="h-44 rounded-3xl glass-card animate-pulse" />
    <div className="h-32 rounded-3xl glass-card animate-pulse" />
  </div>
);

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected UI error' };
  }

  render() {
    if (this.state.hasError) {
      let isEn = false;
      try {
        isEn = typeof localStorage !== 'undefined' && localStorage.getItem('sheveils_lang') === 'en';
      } catch {
        isEn = false;
      }
      return (
        <div className="min-h-full flex items-center justify-center p-4 text-[var(--text)]">
          <div className="w-full max-w-sm glass-panel rounded-3xl p-5 text-center space-y-3">
            <h2 className="text-base font-bold text-[var(--danger)]">
              {isEn ? 'Something went wrong' : 'কিছু একটা সমস্যা হয়েছে'}
            </h2>
            <p className="text-xs text-[var(--text-soft)] break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.href = '/';
              }}
              className="w-full py-2.5 rounded-2xl bg-[var(--primary)] text-white text-xs font-bold cursor-pointer tactile"
            >
              {isEn ? 'Reload' : 'রিলোড করুন'}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, staff, loading } = useAuth();

  if (loading && (!user || !staff)) {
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
    <AppErrorBoundary>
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
            <Route path="/" element={<HomePage />} />
            <Route path="/new" element={<NewOrderPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppErrorBoundary>
  );
}
