import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { PublicOnly, RequireAuth, RequireRole } from './auth/guards'
import { AuthProvider } from './context/AuthProvider'
import { ErpDataProvider } from './context/ErpDataContext'
import { PeriodProvider } from './context/PeriodProvider'
import { ThemeProvider } from './context/ThemeProvider'
import { APP_ROUTES, type AppRoute } from './navigation/routes'
import { AppShell } from './components/layout/AppShell'
import { PageFallback } from './components/layout/PageFallback'
import { LoginPage } from './pages/LoginPage'

// Her sayfa ayrı parça (chunk) olarak yüklenir.
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const UnauthorizedPage = lazy(() => import('./pages/UnauthorizedPage').then((m) => ({ default: m.UnauthorizedPage })))
const AlertsPage = lazy(() => import('./pages/alerts/AlertsPage').then((m) => ({ default: m.AlertsPage })))
const CapacityPage = lazy(() => import('./pages/capacity/CapacityPage').then((m) => ({ default: m.CapacityPage })))
const KpiPage = lazy(() => import('./pages/kpi/KpiPage').then((m) => ({ default: m.KpiPage })))
const ItemsPage = lazy(() => import('./pages/master-data/ItemsPage').then((m) => ({ default: m.ItemsPage })))
const MachinesPage = lazy(() => import('./pages/master-data/MachinesPage').then((m) => ({ default: m.MachinesPage })))
const ShiftCalendarPage = lazy(() => import('./pages/master-data/ShiftCalendarPage').then((m) => ({ default: m.ShiftCalendarPage })))
const DecisionQueuePage = lazy(() => import('./pages/orders/DecisionQueuePage').then((m) => ({ default: m.DecisionQueuePage })))
const OrderDetailPage = lazy(() => import('./pages/orders/OrderDetailPage').then((m) => ({ default: m.OrderDetailPage })))
const OrderNewPage = lazy(() => import('./pages/orders/OrderNewPage').then((m) => ({ default: m.OrderNewPage })))
const OrdersListPage = lazy(() => import('./pages/orders/OrdersListPage').then((m) => ({ default: m.OrdersListPage })))
const ProductionNewPage = lazy(() => import('./pages/production/ProductionNewPage').then((m) => ({ default: m.ProductionNewPage })))
const ProductionRecordsPage = lazy(() => import('./pages/production/ProductionRecordsPage').then((m) => ({ default: m.ProductionRecordsPage })))
const BelowRopPage = lazy(() => import('./pages/stock/BelowRopPage').then((m) => ({ default: m.BelowRopPage })))
const StockBalancesPage = lazy(() => import('./pages/stock/StockBalancesPage').then((m) => ({ default: m.StockBalancesPage })))
const StockLedgerPage = lazy(() => import('./pages/stock/StockLedgerPage').then((m) => ({ default: m.StockLedgerPage })))
const StockTxNewPage = lazy(() => import('./pages/stock/StockTxNewPage').then((m) => ({ default: m.StockTxNewPage })))
const ThresholdsPage = lazy(() => import('./pages/admin/ThresholdsPage').then((m) => ({ default: m.ThresholdsPage })))
const UsersPage = lazy(() => import('./pages/admin/UsersPage').then((m) => ({ default: m.UsersPage })))
const AuditLogPage = lazy(() => import('./pages/admin/AuditLogPage').then((m) => ({ default: m.AuditLogPage })))
const ImportPage = lazy(() => import('./pages/transfer/ImportPage').then((m) => ({ default: m.ImportPage })))
const ExportPage = lazy(() => import('./pages/transfer/ExportPage').then((m) => ({ default: m.ExportPage })))

/** Route için gösterilecek sayfa. Modül ekranları yazıldıkça buraya eklenir. */
function pageFor(route: AppRoute) {
  switch (route.path) {
    case '/pano':
      return <DashboardPage route={route} />
    case '/stok':
      return <StockBalancesPage route={route} />
    case '/stok/rop-alti':
      return <BelowRopPage route={route} />
    case '/stok/islem/yeni':
      return <StockTxNewPage route={route} />
    case '/stok/islemler':
      return <StockLedgerPage route={route} />
    case '/siparisler':
      return <OrdersListPage route={route} />
    case '/siparisler/yeni':
      return <OrderNewPage route={route} />
    case '/siparisler/karar':
      return <DecisionQueuePage route={route} />
    case '/siparisler/:id':
      return <OrderDetailPage route={route} />
    case '/kapasite':
      return <CapacityPage route={route} />
    case '/uretim/yeni':
      return <ProductionNewPage route={route} />
    case '/uretim':
      return <ProductionRecordsPage route={route} />
    case '/kpi':
      return <KpiPage route={route} />
    case '/uyarilar':
      return <AlertsPage route={route} />
    case '/ana-veri/kalemler':
      return <ItemsPage route={route} />
    case '/ana-veri/makineler':
      return <MachinesPage route={route} />
    case '/ana-veri/vardiya-takvimi':
      return <ShiftCalendarPage route={route} />
    case '/yonetim/parametreler':
      return <ThresholdsPage route={route} />
    case '/yonetim/kullanicilar':
      return <UsersPage route={route} />
    case '/yonetim/denetim-kaydi':
      return <AuditLogPage route={route} />
    case '/aktarim/ice':
      return <ImportPage route={route} />
    case '/aktarim/disa':
      return <ExportPage route={route} />
    default:
      return <Navigate to="/pano" replace />
  }
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <PeriodProvider>
          <ErpDataProvider>
            <BrowserRouter>
              <Routes>
                <Route
                  path="/giris"
                  element={
                    <PublicOnly>
                      <LoginPage />
                    </PublicOnly>
                  }
                />
                <Route
                  element={
                    <RequireAuth>
                      <AppShell />
                    </RequireAuth>
                  }
                >
                  <Route path="/" element={<Navigate to="/pano" replace />} />
                  <Route
                    path="/yetkisiz"
                    element={
                      <Suspense fallback={<PageFallback />}>
                        <UnauthorizedPage />
                      </Suspense>
                    }
                  />
                  {APP_ROUTES.map((route) => (
                    <Route
                      key={route.path}
                      path={route.path}
                      element={
                        <RequireRole roles={route.roles}>
                          <Suspense key={route.path} fallback={<PageFallback />}>
                            {pageFor(route)}
                          </Suspense>
                        </RequireRole>
                      }
                    />
                  ))}
                  <Route path="*" element={<Navigate to="/pano" replace />} />
                </Route>
              </Routes>
            </BrowserRouter>
          </ErpDataProvider>
        </PeriodProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}
