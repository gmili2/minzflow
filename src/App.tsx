import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Shell from './components/Shell';
import { useAuth } from './lib/auth';
import { Spinner } from './lib/ui';
import Login from './pages/Login';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const DocList = lazy(() => import('./pages/DocList'));
const DocEdit = lazy(() => import('./pages/DocEdit'));
const DocView = lazy(() => import('./pages/DocView'));
const PrintDoc = lazy(() => import('./pages/PrintDoc'));
const Parties = lazy(() => import('./pages/Parties'));
const PartyView = lazy(() => import('./pages/PartyView'));
const Stocks = lazy(() => import('./pages/Stocks'));
const Treasury = lazy(() => import('./pages/Treasury'));
const Expenses = lazy(() => import('./pages/Expenses'));
const Reports = lazy(() => import('./pages/Reports'));
const Users = lazy(() => import('./pages/Users'));
const Assistant = lazy(() => import('./pages/Assistant'));
const Settings = lazy(() => import('./pages/Settings'));
const Company = lazy(() => import('./pages/Company'));
const Warehouses = lazy(() => import('./pages/stock/Warehouses'));
const QuickSearch = lazy(() => import('./pages/stock/QuickSearch'));
const Vouchers = lazy(() => import('./pages/stock/Vouchers'));
const Movements = lazy(() => import('./pages/stock/Movements'));
const Levels = lazy(() => import('./pages/stock/Levels'));
const Inventory = lazy(() => import('./pages/stock/Inventory'));
const Credits = lazy(() => import('./pages/Credits'));
const CreditDetail = lazy(() => import('./pages/CreditDetail'));
const ExpenseCategories = lazy(() => import('./pages/ExpenseCategories'));
const Employees = lazy(() => import('./pages/staff/Employees'));
const EmployeeView = lazy(() => import('./pages/staff/EmployeeView'));
const DayAttendance = lazy(() => import('./pages/staff/DayAttendance'));
const Payroll = lazy(() => import('./pages/staff/Payroll'));
const PrintPayslip = lazy(() => import('./pages/staff/PrintPayslip'));
const Projects = lazy(() => import('./pages/projects/Projects'));
const ProjectView = lazy(() => import('./pages/projects/ProjectView'));
const SuperHome = lazy(() => import('./pages/super/SuperHome'));
const TenantForm = lazy(() => import('./pages/super/TenantForm'));

/** Segment d'URL → module (droits). */
const PAGE_OF: Record<string, string> = {
  devis: 'devis', bons: 'bons', factures: 'factures', avoirs: 'factures',
  'demandes-prix': 'achats', achats: 'achats', receptions: 'achats', 'factures-achat': 'achats', retours: 'achats',
};

/** Garde de module : redirige vers le tableau de bord si le rôle n'y a pas accès. */
function Need({ module, children }: { module: string; children: React.ReactNode }) {
  const { can } = useAuth();
  return can(module) ? <>{children}</> : <Navigate to="/" replace />;
}

export default function App() {
  const { me, ready } = useAuth();
  const [theme, setTheme] = useState<'light' | 'dark'>(() => { try { return localStorage.getItem('mf-theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } });
  useEffect(() => { try { localStorage.setItem('mf-theme', theme); } catch { /* stockage indisponible */ } }, [theme]);

  if (!ready) return <div className="theme"><Spinner /></div>;
  if (!me) return <div className="theme"><Routes><Route path="*" element={<Login />} /></Routes></div>;

  if (me.role === 'SUPERADMIN') {
    return (
      <div className={'theme ' + (theme === 'dark' ? 'dark' : '')}>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/super" element={<SuperHome />} />
            <Route path="/super/entreprises/nouvelle" element={<TenantForm />} />
            <Route path="/super/entreprises/:id" element={<TenantForm />} />
            <Route path="*" element={<Navigate to="/super" replace />} />
          </Routes>
        </Suspense>
      </div>
    );
  }

  return (
    <div className={'theme ' + (theme === 'dark' ? 'dark' : '')}>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/imprimer/:id" element={<PrintDoc />} />
          <Route path="/imprimer-paie/:id/:month" element={<Need module="personnel"><PrintPayslip /></Need>} />
          <Route element={<Shell theme={theme} setTheme={setTheme} />}>
            <Route index element={<Dashboard />} />
            {Object.entries(PAGE_OF).map(([seg, mod]) => [
              <Route key={seg} path={`/${seg}`} element={<Need module={mod}><DocList kind={seg} /></Need>} />,
              <Route key={seg + 'n'} path={`/${seg}/nouveau`} element={<Need module={mod}><DocEdit kind={seg} /></Need>} />,
              <Route key={seg + 'e'} path={`/${seg}/:id/modifier`} element={<Need module={mod}><DocEdit kind={seg} /></Need>} />,
              <Route key={seg + 'v'} path={`/${seg}/:id`} element={<Need module={mod}><DocView /></Need>} />,
            ])}
            <Route path="/clients" element={<Need module="clients"><Parties kind="clients" /></Need>} />
            <Route path="/clients/:id" element={<Need module="clients"><PartyView kind="clients" /></Need>} />
            <Route path="/fournisseurs" element={<Need module="fournisseurs"><Parties kind="fournisseurs" /></Need>} />
            <Route path="/fournisseurs/:id" element={<Need module="fournisseurs"><PartyView kind="fournisseurs" /></Need>} />
            <Route path="/entreprise" element={<Company />} />
            <Route path="/stocks" element={<Need module="stocks"><Stocks /></Need>} />
            <Route path="/stock/depots" element={<Need module="stocks"><Warehouses /></Need>} />
            <Route path="/stock/recherche" element={<Need module="stocks"><QuickSearch /></Need>} />
            <Route path="/stock/entrees" element={<Need module="stocks"><Vouchers type="BE" /></Need>} />
            <Route path="/stock/sorties" element={<Need module="stocks"><Vouchers type="BS" /></Need>} />
            <Route path="/stock/transferts" element={<Need module="stocks"><Vouchers type="BT" /></Need>} />
            <Route path="/stock/mouvements" element={<Need module="stocks"><Movements /></Need>} />
            <Route path="/stock/etat" element={<Need module="stocks"><Levels /></Need>} />
            <Route path="/stock/inventaire" element={<Need module="stocks"><Inventory /></Need>} />
            <Route path="/tresorerie" element={<Need module="caisse"><Treasury /></Need>} />
            <Route path="/caisse" element={<Need module="caisse"><Treasury fixed="caisse" /></Need>} />
            <Route path="/credit/clients" element={<Need module="factures"><Credits kind="clients" /></Need>} />
            <Route path="/credit/fournisseurs" element={<Need module="achats"><Credits kind="fournisseurs" /></Need>} />
            <Route path="/credit/detail" element={<Need module="factures"><CreditDetail /></Need>} />
            <Route path="/depenses" element={<Need module="depenses"><Expenses /></Need>} />
            <Route path="/depenses/categories" element={<Need module="depenses"><ExpenseCategories /></Need>} />
            <Route path="/personnel" element={<Need module="personnel"><Employees /></Need>} />
            <Route path="/personnel/pointage" element={<Need module="personnel"><DayAttendance /></Need>} />
            <Route path="/personnel/paie" element={<Need module="personnel"><Payroll /></Need>} />
            <Route path="/personnel/:id" element={<Need module="personnel"><EmployeeView /></Need>} />
            <Route path="/projets" element={<Need module="projets"><Projects /></Need>} />
            <Route path="/projets/:id" element={<Need module="projets"><ProjectView /></Need>} />
            <Route path="/bilan" element={<Need module="rapports"><Reports /></Need>} />
            <Route path="/utilisateurs" element={<Need module="utilisateurs"><Users /></Need>} />
            <Route path="/assistant" element={<Need module="assistant"><Assistant /></Need>} />
            <Route path="/parametres" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </div>
  );
}
