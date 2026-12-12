import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { PublicOnly, RequireAuth, RequireRole } from './auth/guards'
import { AuthProvider } from './context/AuthProvider'
import { ErpDataProvider } from './context/ErpDataContext'
import { PeriodProvider } from './context/PeriodProvider'
import { ThemeProvider } from './context/ThemeProvider'
import { APP_ROUTES, type AppRoute } from './navigation/routes'
import { AppShell } from './components/layout/AppShell'
import { DashboardPage } from './pages/DashboardPage'
import { LoginPage } from './pages/LoginPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { UnauthorizedPage } from './pages/UnauthorizedPage'
import { AlertsPage } from './pages/alerts/AlertsPage'
import { CapacityPage } from './pages/capacity/CapacityPage'
import { KpiPage } from './pages/kpi/KpiPage'
import { ItemsPage } from './pages/master-data/ItemsPage'
import { MachinesPage } from './pages/master-data/MachinesPage'
import { ShiftCalendarPage } from './pages/master-data/ShiftCalendarPage'
import { DecisionQueuePage } from './pages/orders/DecisionQueuePage'
import { OrderDetailPage } from './pages/orders/OrderDetailPage'
import { OrderNewPage } from './pages/orders/OrderNewPage'
import { OrdersListPage } from './pages/orders/OrdersListPage'
import { ProductionNewPage } from './pages/production/ProductionNewPage'
import { ProductionRecordsPage } from './pages/production/ProductionRecordsPage'
import { BelowRopPage } from './pages/stock/BelowRopPage'
import { StockBalancesPage } from './pages/stock/StockBalancesPage'
import { StockLedgerPage } from './pages/stock/StockLedgerPage'
import { StockTxNewPage } from './pages/stock/StockTxNewPage'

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
    default:
      return <PlaceholderPage route={route} />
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
                  <Route path="/yetkisiz" element={<UnauthorizedPage />} />
                  {APP_ROUTES.map((route) => (
                    <Route
                      key={route.path}
                      path={route.path}
                      element={<RequireRole roles={route.roles}>{pageFor(route)}</RequireRole>}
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
