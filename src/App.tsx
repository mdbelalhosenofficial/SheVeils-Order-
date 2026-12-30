import React, { Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Layout } from '@/components/Layout';
import { captureAppError } from '@/lib/errorMonitor';
import LoginPage from '@/pages/LoginPage';
import {
  AnalyticsPage,
  HomePage,
  MessagesPage,
  MorePage,
  OrdersPage,
} from '@/components/MainTabViews';

const NewOrderPage = React.lazy(() => import('@/pages/NewOrderPage'));
const PhotoStudioPage = React.lazy(() => import('@/pages/PhotoStudioPage'));
const AiCleanerPage = React.lazy(() => import('@/pages/AiCleanerPage'));
const BgRemovePage = React.lazy(() => import('@/pages/BgRemovePage'));
const CustomersPage = React.lazy(() => import('@/pages/CustomersPage'));

export function preloadRouteModule(path: string): void {
  if (path === '/new') void import('@/pages/NewOrderPage');
  else if (path === '/orders') void import('@/pages/OrdersPage');
  else if (path === '/analytics') void import('@/pages/AnalyticsPage');
  else if (path === '/messages') void import('@/pages/MessagesPage');
  else if (path === '/more') void import('@/pages/MorePage');
  else if (path === '/studio') void import('@/pages/PhotoStudioPage');
  else if (path === '/ai-cleaner') void import('@/pages/AiCleanerPage');
  else if (path === '/bg-remove') void import('@/pages/BgRemovePage');
  else if (path === '/customers') void import('@/pages/CustomersPage');
}

export function preloadAllRouteModules(): void {
  void import('@/pages/NewOrderPage');
  void import('@/pages/OrdersPage');
  void import('@/pages/AnalyticsPage');
  void import('@/pages/MessagesPage');
  void import('@/pages/MorePage');
}

const PageSkeleton: React.FC = () => (
  <div className="space-y-3 py-2">
    <div className="h-24 rounded-3xl glass-card" />
    <div className="h-44 rounded-3xl glass-card" />
    <div className="h-32 rounded-3xl glass-card" />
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

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    captureAppError({
      source: 'boundary',
      error,
      stack: info?.componentStack || error?.stack,
    });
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
            path="/studio"
            element={
              <ProtectedRoute>
                <PhotoStudioPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/ai-cleaner"
            element={
              <ProtectedRoute>
                <AiCleanerPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/bg-remove"
            element={
              <ProtectedRoute>
                <BgRemovePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/customers"
            element={
              <ProtectedRoute>
                <CustomersPage />
              </ProtectedRoute>
            }
          />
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
            <Route path="/more" element={<MorePage />} />
            <Route path="/settings" element={<Navigate to="/more" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppErrorBoundary>
  );
}
