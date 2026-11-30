import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  BedDouble,
  Bell,
  BellRing,
  Building2,
  Bus,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  CreditCard,
  Crown,
  Database,
  Download,
  Eye,
  FileText,
  GraduationCap,
  HelpCircle,
  Layers,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Mail,
  Menu,
  Moon,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  RefreshCw,
  School,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  TrendingUp,
  UserPlus,
  UserRound,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import '../styles/super-admin.css';
import {
  createSchoolWithAdmin,
  getPlatformSettings,
  getSchoolOverviewCounts,
  listPayments,
  listPlatformAuditLogs,
  listPlatformNotifications,
  listSchools,
  listSubscriptionPlans,
  markNotificationRead,
  savePlatformSettings,
  saveSubscriptionPlan,
  tsToIso,
  updateSchoolStatus,
  verifyPlatformPayment,
} from '../lib/erpDb';
import {
  PlatformAuditLog,
  PlatformNotification,
  PlatformPayment,
  PlatformSettings,
  SchoolRecord,
  SubscriptionPlan,
} from '../lib/types';
import { downloadCsv } from '../lib/exports';
import { CampusGlowSvg, ConfirmDialog } from '../components/UiPrimitives';

const indiaCities: Record<string, string[]> = {
  'Andaman and Nicobar Islands': ['Port Blair'],
  'Andhra Pradesh': ['Amaravati', 'Visakhapatnam', 'Vijayawada', 'Tirupati'],
  'Arunachal Pradesh': ['Itanagar', 'Tawang', 'Pasighat'],
  Assam: ['Dispur', 'Guwahati', 'Dibrugarh', 'Silchar'],
  Bihar: ['Patna', 'Gaya', 'Bhagalpur', 'Muzaffarpur'],
  Chandigarh: ['Chandigarh'],
  Chhattisgarh: ['Raipur', 'Bilaspur', 'Durg'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Daman', 'Silvassa'],
  Delhi: ['New Delhi', 'Delhi'],
  Goa: ['Panaji', 'Margao', 'Vasco da Gama'],
  Gujarat: ['Gandhinagar', 'Ahmedabad', 'Surat', 'Vadodara', 'Rajkot'],
  Haryana: ['Chandigarh', 'Gurugram', 'Faridabad', 'Panipat'],
  'Himachal Pradesh': ['Shimla', 'Dharamshala', 'Manali'],
  'Jammu and Kashmir': ['Srinagar', 'Jammu'],
  Jharkhand: ['Ranchi', 'Jamshedpur', 'Dhanbad'],
  Karnataka: ['Bengaluru', 'Mysuru', 'Mangaluru', 'Hubballi'],
  Kerala: ['Thiruvananthapuram', 'Kochi', 'Kozhikode', 'Thrissur'],
  Ladakh: ['Leh', 'Kargil'],
  Lakshadweep: ['Kavaratti'],
  'Madhya Pradesh': ['Bhopal', 'Indore', 'Jabalpur', 'Gwalior'],
  Maharashtra: ['Mumbai', 'Pune', 'Nagpur', 'Nashik', 'Chhatrapati Sambhajinagar'],
  Manipur: ['Imphal'],
  Meghalaya: ['Shillong'],
  Mizoram: ['Aizawl'],
  Nagaland: ['Kohima', 'Dimapur'],
  Odisha: ['Bhubaneswar', 'Cuttack', 'Rourkela'],
  Puducherry: ['Puducherry'],
  Punjab: ['Chandigarh', 'Ludhiana', 'Amritsar', 'Jalandhar'],
  Rajasthan: ['Jaipur', 'Jodhpur', 'Udaipur', 'Ajmer', 'Kota'],
  Sikkim: ['Gangtok'],
  'Tamil Nadu': ['Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli'],
  Telangana: ['Hyderabad', 'Warangal', 'Nizamabad'],
  Tripura: ['Agartala'],
  'Uttar Pradesh': ['Lucknow', 'Kanpur', 'Varanasi', 'Agra', 'Prayagraj', 'Noida'],
  Uttarakhand: ['Dehradun', 'Haridwar', 'Haldwani'],
  'West Bengal': ['Kolkata', 'Siliguri', 'Asansol'],
};
const indiaStates = Object.keys(indiaCities);

const navGroups: Array<{
  section: string;
  items: Array<[string, React.ComponentType<{ size?: number }>, string?]>;
}> = [
  {
    section: 'PLATFORM',
    items: [
      ['Dashboard', LayoutDashboard],
      ['Schools', School],
      ['Subscriptions', Layers],
      ['Payments & UTR', CreditCard],
      ['Revenue & Reports', BarChart3],
      ['Users & Admins', Users],
      ['Permissions', ShieldCheck],
      ['Plans & Pricing', Crown],
    ],
  },
  {
    section: 'SYSTEM',
    items: [
      ['Notifications', BellRing],
      ['Audit Logs', ScrollText],
      ['System Logs', Activity],
      ['Backup & Restore', Database],
      ['Settings', Settings],
    ],
  },
];

const money = (n: number | string | null | undefined) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

interface MappedSchool {
  id: string;
  recordId: string;
  name: string;
  city: string;
  students: number;
  teachers: number;
  plan: string;
  billing: string;
  renewal: string;
  status: string;
  rawStatus: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  daysLeft: number | null;
  amount: number;
  admin: string;
  adminEmail: string;
  email: string;
  phone: string;
  type: string;
  createdAt: string;
  raw: SchoolRecord;
}

function mapSchool(s: SchoolRecord): MappedSchool {
  const endsAt = s.subscriptionEndsAt ? new Date(s.subscriptionEndsAt) : null;
  const daysLeft = endsAt ? Math.ceil((endsAt.getTime() - Date.now()) / 86_400_000) : Infinity;
  let status = 'Active';
  if (s.status === 'SUSPENDED') status = 'Suspended';
  else if (s.status === 'ARCHIVED') status = 'Archived';
  else if (endsAt && daysLeft < 0) status = 'Expired';
  else if (endsAt && daysLeft <= 7) status = 'Expiring Soon';
  return {
    id: s.registrationNo,
    recordId: s.id,
    name: s.name,
    city: `${s.city || ''}${s.city && s.state ? ', ' : ''}${s.state || ''}` || '—',
    students: s.studentCount || 0,
    teachers: s.teacherCount || 0,
    plan: s.planName || 'Unassigned',
    billing: s.billingCycle || '—',
    renewal: endsAt ? endsAt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
    status,
    rawStatus: s.status,
    daysLeft: endsAt ? daysLeft : null,
    amount: Number(s.planPrice || 0),
    admin: s.primaryAdminName || '—',
    adminEmail: s.primaryAdminEmail || '—',
    email: s.email || '—',
    phone: s.phone || '—',
    type: s.type || 'CBSE',
    createdAt: new Date(tsToIso(s.createdAt)).toLocaleDateString('en-IN'),
    raw: s,
  };
}

export function SuperAdminPortal({
  authUser,
  onLogout,
  onSwitchPortal,
}: {
  authUser: User;
  onLogout: () => Promise<void>;
  onSwitchPortal: (portal: 'launcher' | 'school' | 'staff' | 'parent', schoolId?: string) => void;
}) {
  const [page, setPage] = useState('Dashboard');
  const pageHistory = useRef<string[]>([]);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return window.localStorage.getItem('school-office-theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [rawSchools, setRawSchools] = useState<SchoolRecord[]>([]);
  const [payments, setPayments] = useState<PlatformPayment[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [notifications, setNotifications] = useState<PlatformNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<PlatformAuditLog[]>([]);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [planFilter, setPlanFilter] = useState('All Plans');
  const [stateFilter, setStateFilter] = useState('All States');
  const [modal, setModal] = useState('');
  const [selected, setSelected] = useState<MappedSchool | null>(null);
  const [mobile, setMobile] = useState(false);
  const [cycle, setCycle] = useState('Monthly');
  const [toast, setToast] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<{ school: MappedSchool; nextStatus: 'ACTIVE' | 'SUSPENDED' } | null>(null);

  const emptySchoolForm = {
    name: '',
    reg: '',
    type: 'CBSE',
    address: '',
    city: '',
    state: '',
    pin: '',
    phone: '',
    email: '',
    principal: '',
    students: '',
    teachers: '',
    plan: 'Pro',
    billing: 'Monthly' as 'Monthly' | 'Quarterly' | 'Yearly',
    amount: '15000',
    adminName: '',
    adminEmail: '',
    adminPhone: '',
    adminPassword: '',
  };
  const [schoolForm, setSchoolForm] = useState(emptySchoolForm);

  const notify = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(''), 3200);
  };

  async function refreshAll() {
    setLoading(true);
    try {
      const [sList, pList, plList, nList, aList, cfg] = await Promise.all([
        listSchools(authUser),
        listPayments(authUser),
        listSubscriptionPlans(authUser),
        listPlatformNotifications(authUser),
        listPlatformAuditLogs(),
        getPlatformSettings(),
      ]);
      setRawSchools(sList);
      setPayments(pList);
      setPlans(plList);
      setNotifications(nList);
      setAuditLogs(aList);
      setPlatformSettings(cfg);
    } catch (e: any) {
      notify(e?.message || 'Unable to load platform data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshAll();
  }, [authUser.uid]);

  const schools = useMemo(() => rawSchools.map(mapSchool), [rawSchools]);

  const mappedPayments = useMemo(
    () =>
      payments.map((p) => ({
        raw: p,
        id: p.id,
        school: p.schoolName || '—',
        plan: p.planName || '—',
        amount: Number(p.amount || 0),
        utr: p.utr,
        method: p.paymentMode,
        submittedAt: tsToIso(p.submittedAt),
        submitted: new Date(tsToIso(p.submittedAt)).toLocaleString('en-IN'),
        status:
          p.status === 'PENDING'
            ? 'Pending'
            : p.status === 'VERIFIED'
              ? 'Verified'
              : p.status === 'REJECTED'
                ? 'Rejected'
                : p.status,
        billing: p.billingCycle || '—',
      })),
    [payments],
  );

  // Derived analytics directly from Firestore records (never fake)
  const revenueSeries = useMemo(() => {
    const months: Array<{ m: string; key: string; v: number }> = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        m: d.toLocaleDateString('en-US', { month: 'short' }),
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        v: 0,
      });
    }
    for (const p of payments) {
      if (p.status !== 'VERIFIED') continue;
      const k = tsToIso(p.submittedAt).slice(0, 7);
      const slot = months.find((m) => m.key === k);
      if (slot) slot.v += Number(p.amount || 0);
    }
    return months;
  }, [payments]);

  const schoolGrowthSeries = useMemo(() => {
    const months: Array<{ m: string; key: string; schools: number }> = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        m: d.toLocaleDateString('en-US', { month: 'short' }),
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        schools: 0,
      });
    }
    for (const s of rawSchools) {
      const k = tsToIso(s.createdAt).slice(0, 7);
      const slot = months.find((m) => m.key === k);
      if (slot) slot.schools += 1;
    }
    return months;
  }, [rawSchools]);

  const recentActivities = useMemo(
    () =>
      auditLogs.slice(0, 6).map((a) => ({
        id: a.id,
        text: `${a.action.replace(/_/g, ' ')} (${a.schoolName || a.targetType})`,
        actor: a.actorName || 'Super Admin',
        createdAt: tsToIso(a.createdAt),
      })),
    [auditLogs],
  );

  const revenueByPlan = useMemo(() => {
    return plans.map((plan) => {
      const rev = payments
        .filter((p) => p.status === 'VERIFIED' && p.planName === plan.name)
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);
      return {
        id: plan.id,
        name: plan.name,
        billingCycle: plan.billingCycle,
        revenue: rev,
      };
    });
  }, [plans, payments]);

  const filtered = useMemo(
    () =>
      schools.filter(
        (s) =>
          (filter === 'All' || s.status === filter) &&
          (planFilter === 'All Plans' || s.plan === planFilter) &&
          (stateFilter === 'All States' || s.city.endsWith(`, ${stateFilter}`)) &&
          `${s.name} ${s.id} ${s.city} ${s.admin}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [schools, filter, planFilter, stateFilter, query],
  );

  const go = (p: string) => {
    if (p !== page) pageHistory.current.push(page);
    setPage(p);
    setMobile(false);
    setQuery('');
  };

  const goBack = () => {
    const previous = pageHistory.current.pop();
    if (previous) {
      setPage(previous);
      setMobile(false);
      setQuery('');
    }
  };

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    try {
      window.localStorage.setItem('school-office-theme', nextTheme);
    } catch {
      // ignore storage errors
    }
  };

  const addSchool = async () => {
    if (
      !schoolForm.name.trim() ||
      !schoolForm.reg.trim() ||
      !schoolForm.address.trim() ||
      !schoolForm.city.trim() ||
      !schoolForm.state ||
      !schoolForm.email.trim() ||
      !schoolForm.adminName.trim() ||
      !schoolForm.adminEmail.trim() ||
      !schoolForm.adminPassword.trim()
    ) {
      notify('Complete all required school and administrator fields.');
      return;
    }
    if (!/^[6-9][0-9]{9}$/.test(schoolForm.phone) || !/^[6-9][0-9]{9}$/.test(schoolForm.adminPhone) || !/^[0-9]{6}$/.test(schoolForm.pin)) {
      notify('Enter valid 10-digit phone numbers (starting 6–9) and a 6-digit PIN code.');
      return;
    }
    if (schoolForm.adminPassword.length < 10) {
      notify('Temporary password must be at least 10 characters.');
      return;
    }
    setSaving(true);
    try {
      const created = await createSchoolWithAdmin(authUser, {
        registrationNo: schoolForm.reg,
        name: schoolForm.name,
        type: schoolForm.type,
        address: schoolForm.address,
        city: schoolForm.city,
        state: schoolForm.state,
        postalCode: schoolForm.pin,
        phone: `+91${schoolForm.phone}`,
        email: schoolForm.email,
        principalName: schoolForm.principal || schoolForm.adminName,
        studentCount: Number(schoolForm.students) || 0,
        teacherCount: Number(schoolForm.teachers) || 0,
        planName: schoolForm.plan,
        billingCycle: schoolForm.billing,
        planPrice: Number(schoolForm.amount) || 0,
        adminName: schoolForm.adminName,
        adminEmail: schoolForm.adminEmail,
        adminPhone: `+91${schoolForm.adminPhone}`,
        adminPassword: schoolForm.adminPassword,
      });
      await refreshAll();
      setSelected(mapSchool(created));
      setModal('');
      setSchoolForm(emptySchoolForm);
      go('Schools');
      notify('School, primary School Admin, and trial subscription saved.');
    } catch (error: any) {
      notify(error?.message || 'Could not save the school. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const verify = async (paymentRow: (typeof mappedPayments)[number], status: 'Verified' | 'Rejected') => {
    try {
      await verifyPlatformPayment(authUser, paymentRow.raw, status === 'Verified' ? 'VERIFIED' : 'REJECTED');
      await refreshAll();
      notify(`Payment ${status.toLowerCase()} and audit record saved.`);
    } catch (error: any) {
      notify(error?.message || 'Payment verification failed.');
    }
  };

  const toggleSchoolStatus = async () => {
    if (!confirmTarget) return;
    setSaving(true);
    try {
      await updateSchoolStatus(authUser, confirmTarget.school.recordId, confirmTarget.nextStatus, confirmTarget.school.name);
      await refreshAll();
      if (selected?.recordId === confirmTarget.school.recordId) {
        setSelected((prev) =>
          prev
            ? {
                ...prev,
                rawStatus: confirmTarget.nextStatus,
                status: confirmTarget.nextStatus === 'ACTIVE' ? 'Active' : 'Suspended',
              }
            : null,
        );
      }
      notify(`School ${confirmTarget.school.name} is now ${confirmTarget.nextStatus.toLowerCase()}.`);
      setConfirmTarget(null);
    } catch (e: any) {
      notify(e?.message || 'Unable to change school status.');
    } finally {
      setSaving(false);
    }
  };

  const userName = authUser.displayName || 'Super Admin';
  const initials = userName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="sa-portal-root">
      <div className={`app-shell ${theme === 'light' ? 'theme-light' : ''}`}>
        <aside className={`sidebar ${mobile ? 'show' : ''}`}>
          <div className="brand">
            <div className="brand-mark">
              <GraduationCap size={26} />
            </div>
            <div>
              <b>School Office Suite</b>
              <small>Super Admin Platform</small>
            </div>
            <button className="mobile-close" onClick={() => setMobile(false)} aria-label="Close menu">
              <X />
            </button>
          </div>
          {navGroups.map((group) => (
            <div className="nav-group" key={group.section}>
              <label>{group.section}</label>
              {group.items.map(([name, Icon, badge]) => (
                <button
                  key={name}
                  className={`nav-item ${page === name ? 'active' : ''}`}
                  onClick={() => go(name)}
                >
                  <Icon size={18} />
                  <span>{name}</span>
                  {badge && <em>{badge}</em>}
                </button>
              ))}
            </div>
          ))}
          <div className="sidebar-art">
            <div className="orbit o1" />
            <CampusGlowSvg className="school-art-image" />
            <div className="art-caption">
              One platform
              <br />
              <b>Multiple Schools</b>
            </div>
          </div>
          <div className="side-version">v1.0.0 &nbsp; • &nbsp; Super Admin</div>
        </aside>

        <main className="main-area">
          <header className="topbar">
            <button className="hamb" onClick={() => setMobile(!mobile)} aria-label="Toggle navigation">
              <Menu />
            </button>
            <div className="page-heading">
              <button
                className="back-btn"
                type="button"
                onClick={goBack}
                disabled={!pageHistory.current.length}
                title={pageHistory.current.length ? `Back to ${pageHistory.current[pageHistory.current.length - 1]}` : 'No previous page'}
              >
                <ChevronLeft size={14} aria-hidden="true" />
                <span>Back</span>
              </button>
              <div className="crown">
                <Crown size={28} />
              </div>
              <div>
                <h1>{page === 'Dashboard' ? 'Super Admin Dashboard' : page}</h1>
                <p>{pageSubtitle(page)}</p>
              </div>
            </div>
            <div className="top-actions">
              <div className="global-search">
                <Search size={16} />
                <input
                  placeholder="Search schools, admins, UTR, payments..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <kbd>Ctrl K</kbd>
              </div>
              <button
                className="back-btn"
                type="button"
                onClick={() => onSwitchPortal('launcher')}
                title="Switch portal"
              >
                Portals
              </button>
              <button
                className="icon-btn theme-toggle"
                type="button"
                onClick={toggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              >
                {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
              </button>
              <button className="icon-btn" onClick={() => go('Notifications')} aria-label="Open notifications">
                <Bell size={19} />
                {notifications.some((n) => !n.readAt) && <i />}
              </button>
              <button className="icon-btn help-btn" type="button" onClick={() => refreshAll()} title="Refresh platform data">
                <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
              </button>
              <div className="profile">
                <span className="avatar">{initials || 'SA'}</span>
                <span>
                  <b>{userName}</b>
                  <small>{authUser.email || 'Platform Owner'}</small>
                </span>
                <ChevronDown size={15} />
              </div>
              <button className="logout-btn" type="button" onClick={onLogout} aria-label="Sign out" title="Sign out">
                <LogOut size={17} />
              </button>
            </div>
          </header>

          <div className="content">
            {page === 'Dashboard' && (
              <Dashboard
                schools={schools}
                payments={mappedPayments}
                revenueSeries={revenueSeries}
                recentActivities={recentActivities}
                schoolGrowthSeries={schoolGrowthSeries}
                cycle={cycle}
                setCycle={setCycle}
                go={go}
                setSelected={setSelected}
                setModal={setModal}
              />
            )}
            {page === 'Schools' && (
              <SchoolsPage
                schools={filtered}
                all={schools}
                query={query}
                setQuery={setQuery}
                filter={filter}
                setFilter={setFilter}
                planFilter={planFilter}
                setPlanFilter={setPlanFilter}
                stateFilter={stateFilter}
                setStateFilter={setStateFilter}
                setSelected={setSelected}
                setModal={setModal}
                go={go}
                onToggleStatus={(s: MappedSchool) =>
                  setConfirmTarget({
                    school: s,
                    nextStatus: s.rawStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                  })
                }
              />
            )}
            {page === 'School Profile' && (
              <SchoolProfile
                school={selected}
                authUser={authUser}
                go={go}
                onToggleStatus={(s: MappedSchool) =>
                  setConfirmTarget({
                    school: s,
                    nextStatus: s.rawStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                  })
                }
                onOpenSchoolPortal={(s) => onSwitchPortal('school', s.recordId)}
              />
            )}
            {page === 'Subscriptions' && (
              <Subscriptions schools={schools} plans={plans} payments={mappedPayments} revenueSeries={revenueSeries} go={go} />
            )}
            {page === 'Payments & UTR' && (
              <Payments payments={mappedPayments} verify={verify} query={query} setQuery={setQuery} />
            )}
            {page === 'Revenue & Reports' && (
              <Reports schools={schools} payments={mappedPayments} revenueSeries={revenueSeries} revenueByPlan={revenueByPlan} />
            )}
            {page === 'Users & Admins' && <UsersPage schools={schools} />}
            {page === 'Permissions' && <Permissions schools={schools} />}
            {page === 'Plans & Pricing' && <Plans plans={plans} schools={schools} onRefresh={refreshAll} notify={notify} />}
            {page === 'Notifications' && (
              <Notifications
                notifications={notifications}
                markRead={async (id) => {
                  try {
                    await markNotificationRead(id);
                    await refreshAll();
                  } catch (error: any) {
                    notify(error?.message || 'Unable to update notification.');
                  }
                }}
              />
            )}
            {page === 'Audit Logs' && <Logs events={auditLogs} />}
            {page === 'System Logs' && <Logs system />}
            {page === 'Backup & Restore' && <Backup schools={rawSchools} payments={payments} plans={plans} />}
            {page === 'Settings' && (
              <SettingsPage
                authUser={authUser}
                settings={platformSettings}
                onSaved={refreshAll}
                notify={notify}
              />
            )}
          </div>
        </main>

        {modal === 'school' && (
          <CreateSchoolModal
            close={() => setModal('')}
            schoolForm={schoolForm}
            setSchoolForm={setSchoolForm}
            addSchool={addSchool}
            saving={saving}
          />
        )}

        <ConfirmDialog
          open={Boolean(confirmTarget)}
          title={confirmTarget?.nextStatus === 'SUSPENDED' ? 'Suspend School Access?' : 'Activate School Access?'}
          message={
            confirmTarget?.nextStatus === 'SUSPENDED'
              ? `Suspending ${confirmTarget.school.name} will immediately block School Admin, Staff, and Parent logins for this school while keeping all data intact.`
              : `Activating ${confirmTarget?.school.name} restores portal access for its School Admin, Staff, and Parents.`
          }
          confirmLabel={confirmTarget?.nextStatus === 'SUSPENDED' ? 'Suspend School' : 'Activate School'}
          danger={confirmTarget?.nextStatus === 'SUSPENDED'}
          busy={saving}
          onConfirm={toggleSchoolStatus}
          onCancel={() => setConfirmTarget(null)}
        />

        {toast && (
          <div className="toast" role="status">
            <CheckCircle2 size={17} />
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}

function pageSubtitle(p: string) {
  return (
    ({
      Dashboard: 'Manage schools, subscriptions, payments and platform operations',
      Schools: 'Register schools, manage status and inspect isolated records',
      Subscriptions: 'Review subscription plans and renewal dates',
      'Payments & UTR': 'Review submitted UTRs and confirm school payments',
      'Revenue & Reports': 'Platform performance, revenue and financial insights',
      'Users & Admins': 'Review platform school administrators and primary accounts',
      Permissions: 'Inspect platform roles and school isolation policies',
      'Plans & Pricing': 'Manage subscription plans stored in Cloud Firestore',
      Notifications: 'Platform alerts and school communication',
      'Audit Logs': 'Track sensitive actions across the platform',
      'System Logs': 'Platform runtime diagnostics & connection status',
      'Backup & Restore': 'Export JSON snapshot of platform records',
      Settings: 'Manage global platform configuration',
    } as Record<string, string>)[p] || 'School Office Suite platform management'
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  tone = 'blue',
  sub,
}: {
  icon: React.ComponentType<{ size?: number }>;
  label: string;
  value: string | number;
  tone?: string;
  sub?: string;
}) {
  return (
    <div className={`stat-card ${tone}`}>
      <div className="stat-icon">
        <Icon size={22} />
      </div>
      <div className="stat-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        {sub && <small>{sub}</small>}
      </div>
    </div>
  );
}

function Panel({
  title,
  children,
  action,
  icon: Icon,
  className = '',
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ size?: number }>;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-head">
        {Icon && <Icon size={19} />}
        <h3>{title}</h3>
        {action && <div className="panel-action">{action}</div>}
      </div>
      {children}
    </section>
  );
}

function Dashboard({
  schools,
  payments,
  revenueSeries,
  recentActivities,
  schoolGrowthSeries,
  cycle,
  setCycle,
  go,
  setModal,
}: any) {
  const pending = payments.filter((p: any) => p.status === 'Pending');
  const totalStudents = schools.reduce((sum: number, s: MappedSchool) => sum + s.students, 0);
  const totalTeachers = schools.reduce((sum: number, s: MappedSchool) => sum + s.teachers, 0);
  const verifiedRevenue = payments
    .filter((p: any) => p.status === 'Verified')
    .reduce((sum: number, p: any) => sum + p.amount, 0);
  const now = new Date();
  const periodRevenue =
    cycle === 'Monthly'
      ? payments
          .filter((p: any) => p.status === 'Verified' && new Date(p.submittedAt).getMonth() === now.getMonth() && new Date(p.submittedAt).getFullYear() === now.getFullYear())
          .reduce((sum: number, p: any) => sum + p.amount, 0)
      : payments
          .filter((p: any) => p.status === 'Verified' && new Date(p.submittedAt).getFullYear() === now.getFullYear())
          .reduce((sum: number, p: any) => sum + p.amount, 0);

  const activeCount = schools.filter((s: MappedSchool) => s.status === 'Active').length;
  const expiringCount = schools.filter((s: MappedSchool) => s.status === 'Expiring Soon').length;
  const expiredCount = schools.filter((s: MappedSchool) => s.status === 'Expired' || s.status === 'Suspended').length;

  return (
    <>
      <div className="stats-grid">
        <Stat icon={School} label="Total Schools" value={schools.length} />
        <Stat icon={Users} label="Total Students" value={totalStudents.toLocaleString('en-IN')} tone="cyan" />
        <Stat icon={GraduationCap} label="Total Teachers" value={totalTeachers.toLocaleString('en-IN')} tone="purple" />
        <Stat icon={Layers} label="Active Subscriptions" value={activeCount} tone="violet" />
      </div>

      <div className="dashboard-grid top-grid">
        <Panel
          title="Subscription Revenue"
          icon={BarChart3}
          action={
            <div className="segmented">
              <button className={cycle === 'Monthly' ? 'selected' : ''} onClick={() => setCycle('Monthly')}>
                Monthly
              </button>
              <button className={cycle === 'Yearly' ? 'selected' : ''} onClick={() => setCycle('Yearly')}>
                Yearly
              </button>
            </div>
          }
        >
          <div className="revenue-number">
            {money(periodRevenue)} <span>Verified</span>
          </div>
          <p className="muted">verified payments this {cycle.toLowerCase()}</p>
          <div className="chart">
            <ResponsiveContainer width="100%" height={180}>
              <AreaChart data={revenueSeries}>
                <defs>
                  <linearGradient id="saRevGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#16c8ff" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#16c8ff" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#1b3159" strokeDasharray="3 4" />
                <XAxis dataKey="m" stroke="#8194bd" tick={{ fontSize: 11 }} />
                <YAxis stroke="#8194bd" tick={{ fontSize: 10 }} />
                <Tooltip contentStyle={{ background: '#0b1734', border: '1px solid #2865a9', borderRadius: 10 }} />
                <Area type="monotone" dataKey="v" stroke="#22c8ff" strokeWidth={3} fill="url(#saRevGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Revenue Overview" icon={Wallet}>
          <div className="overview-line">
            <CalendarDays />
            <span>
              Verified revenue<strong>{money(verifiedRevenue)}</strong>
            </span>
            <em>INR</em>
          </div>
          <div className="overview-line">
            <Clock3 />
            <span>
              Pending UTR reviews<strong>{pending.length}</strong>
            </span>
          </div>
        </Panel>

        <Panel title="Subscription Status" icon={Layers}>
          <div className="donut-wrap">
            <ResponsiveContainer width="55%" height={190}>
              <PieChart>
                <Pie
                  data={[
                    { name: 'Active', value: Math.max(0, activeCount) },
                    { name: 'Expiring', value: Math.max(0, expiringCount) },
                    { name: 'Expired', value: Math.max(0, expiredCount) },
                  ]}
                  dataKey="value"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={4}
                >
                  <Cell fill="#00d6a0" />
                  <Cell fill="#ffbd36" />
                  <Cell fill="#ff5475" />
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="donut-center">
              <b>{schools.length}</b>
              <small>Schools</small>
            </div>
            <div className="legend">
              <p>
                <i className="green" />Active <b>{activeCount}</b>
              </p>
              <p>
                <i className="yellow" />Expiring Soon <b>{expiringCount}</b>
              </p>
              <p>
                <i className="red" />Inactive / Expired <b>{expiredCount}</b>
              </p>
            </div>
          </div>
        </Panel>
      </div>

      <div className="dashboard-grid lower-grid">
        <Panel
          title="Pending UTR Confirmations"
          icon={FileText}
          action={
            <button className="text-link" onClick={() => go('Payments & UTR')}>
              View All <ArrowUpRight size={14} />
            </button>
          }
        >
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>School Name</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>UTR No.</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pending.slice(0, 5).map((p: any) => (
                  <tr key={p.id}>
                    <td>{p.school}</td>
                    <td>
                      <span className="badge">{p.plan}</span>
                    </td>
                    <td>{money(p.amount)}</td>
                    <td>{p.utr}</td>
                    <td>{p.submitted}</td>
                    <td>
                      <button className="mini primary" onClick={() => go('Payments & UTR')}>
                        Verify
                      </button>
                    </td>
                  </tr>
                ))}
                {!pending.length && (
                  <tr>
                    <td colSpan={6} className="empty">
                      No pending UTR submissions right now.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel
          title="Expiring Subscriptions"
          icon={BellRing}
          action={
            <button className="text-link" onClick={() => go('Subscriptions')}>
              View All <ArrowUpRight size={14} />
            </button>
          }
        >
          <div className="expiring-list">
            {schools
              .filter((s: MappedSchool) => s.status === 'Expiring Soon' || s.status === 'Expired')
              .map((s: MappedSchool) => (
                <div className="expiring-row" key={s.recordId}>
                  <School size={18} />
                  <span>{s.name}</span>
                  <span className={`badge ${s.status === 'Expired' ? 'red' : 'yellow'}`}>
                    {s.status === 'Expired' ? 'Expired' : `${s.daysLeft} days`}
                  </span>
                  <ChevronRight size={15} />
                </div>
              ))}
            {schools.filter((s: MappedSchool) => s.status === 'Expiring Soon' || s.status === 'Expired').length === 0 && (
              <p className="activity-empty">All onboarded schools are within active subscription terms.</p>
            )}
          </div>
        </Panel>
      </div>

      <div className="dashboard-grid bottom-grid">
        <Panel title="Platform Growth" icon={BarChart3}>
          <ResponsiveContainer width="100%" height={155}>
            <BarChart data={schoolGrowthSeries}>
              <CartesianGrid stroke="#1b3159" strokeDasharray="3 4" />
              <XAxis dataKey="m" stroke="#8194bd" tick={{ fontSize: 11 }} />
              <YAxis stroke="#8194bd" tick={{ fontSize: 10 }} allowDecimals={false} />
              <Tooltip contentStyle={{ background: '#0b1734', border: '1px solid #2865a9' }} />
              <Bar dataKey="schools" fill="#7960ff" radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        <Panel title="Recent Activities" icon={Activity}>
          <div className="activity-list">
            {recentActivities.length ? (
              recentActivities.map((act: any) => (
                <div className="activity-item" key={act.id}>
                  <i />
                  <span>
                    {act.text}
                    <small>
                      {act.actor} · {relativeTime(act.createdAt)}
                    </small>
                  </span>
                </div>
              ))
            ) : (
              <p className="activity-empty">No activity has been recorded yet.</p>
            )}
          </div>
        </Panel>

        <Panel title="Quick Actions" icon={TrendingUp} className="quick-actions-panel">
          <div className="quick-grid">
            <button onClick={() => setModal('school')}>
              <School />
              Add School
            </button>
            <button onClick={() => go('Plans & Pricing')}>
              <Layers />
              View Plans
            </button>
            <button onClick={() => go('Payments & UTR')}>
              <ShieldCheck />
              Verify UTR
            </button>
            <button onClick={() => go('Revenue & Reports')}>
              <BarChart3 />
              View Reports
            </button>
          </div>
        </Panel>
      </div>

      <div className="dashboard-pulse">
        <div className="pulse-heading">
          <div>
            <span>PLATFORM PULSE</span>
            <h3>Today at a glance</h3>
          </div>
          <p>Key items that may need your attention</p>
        </div>
        <div className="pulse-cards">
          <button onClick={() => go('Payments & UTR')}>
            <span className="pulse-icon cyan">
              <CreditCard />
            </span>
            <span>
              <small>Payments to review</small>
              <b>{pending.length} pending UTRs</b>
            </span>
            <ArrowUpRight />
          </button>
          <button onClick={() => go('Subscriptions')}>
            <span className="pulse-icon amber">
              <BellRing />
            </span>
            <span>
              <small>Renewal watch</small>
              <b>{expiringCount + expiredCount} schools need attention</b>
            </span>
            <ArrowUpRight />
          </button>
          <button onClick={() => go('Schools')}>
            <span className="pulse-icon violet">
              <School />
            </span>
            <span>
              <small>School network</small>
              <b>{schools.length} schools on platform</b>
            </span>
            <ArrowUpRight />
          </button>
        </div>
      </div>
    </>
  );
}

function relativeTime(value: string) {
  const elapsed = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  const units: Array<[number, Intl.RelativeTimeFormatUnit]> = [
    [31536000, 'year'],
    [2592000, 'month'],
    [604800, 'week'],
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
    [1, 'second'],
  ];
  const [seconds, unit] = units.find(([size]) => elapsed >= size) || units[units.length - 1];
  return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-Math.floor(elapsed / seconds), unit);
}

function SchoolsPage({
  schools,
  all,
  query,
  setQuery,
  filter,
  setFilter,
  planFilter,
  setPlanFilter,
  stateFilter,
  setStateFilter,
  setSelected,
  setModal,
  go,
  onToggleStatus,
}: any) {
  return (
    <>
      <div className="page-toolbar">
        <div className="filter-tabs">
          {['All', 'Active', 'Suspended', 'Expiring Soon', 'Expired'].map((f) => (
            <button className={filter === f ? 'selected' : ''} onClick={() => setFilter(f)} key={f}>
              {f} {f === 'All' ? `(${all.length})` : ''}
            </button>
          ))}
        </div>
        <div className="toolbar-actions">
          <div className="table-search">
            <Search size={15} />
            <input
              placeholder="Search by school name, ID, admin..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select aria-label="Filter by subscription plan" value={planFilter} onChange={(e) => setPlanFilter(e.target.value)}>
            <option>All Plans</option>
            <option>Pro</option>
            <option>Standard</option>
            <option>Enterprise</option>
            <option>Unassigned</option>
          </select>
          <select aria-label="Filter by state" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option>All States</option>
            {indiaStates.map((st) => (
              <option key={st}>{st}</option>
            ))}
          </select>
          <button className="btn primary" onClick={() => setModal('school')}>
            <Plus size={16} /> Onboard School
          </button>
        </div>
      </div>

      <Panel title={`All Schools (${schools.length})`} icon={School}>
        <div className="table-scroll">
          <table className="wide-table">
            <thead>
              <tr>
                <th>School ID</th>
                <th>School Name</th>
                <th>Location</th>
                <th>Students</th>
                <th>Teachers</th>
                <th>Plan</th>
                <th>Billing</th>
                <th>Next Renewal</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {schools.map((s: MappedSchool) => (
                <tr key={s.recordId}>
                  <td>{s.id}</td>
                  <td>
                    <b>{s.name}</b>
                    <small className="cell-sub">{s.admin}</small>
                  </td>
                  <td>{s.city}</td>
                  <td>{s.students.toLocaleString('en-IN')}</td>
                  <td>{s.teachers}</td>
                  <td>
                    <span className="badge">{s.plan}</span>
                  </td>
                  <td>{s.billing}</td>
                  <td>{s.renewal}</td>
                  <td>
                    <span className={`badge ${s.status === 'Active' ? 'green' : s.status === 'Expired' || s.status === 'Suspended' ? 'red' : 'yellow'}`}>
                      {s.status}
                    </span>
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        className="icon-action"
                        title={`View ${s.name}`}
                        aria-label={`View ${s.name}`}
                        onClick={() => {
                          setSelected(s);
                          go('School Profile');
                        }}
                      >
                        <Eye size={15} />
                      </button>
                      <button
                        className={`mini ${s.rawStatus === 'ACTIVE' ? 'danger' : 'primary'}`}
                        onClick={() => onToggleStatus(s)}
                      >
                        {s.rawStatus === 'ACTIVE' ? (
                          <>
                            <PauseCircle size={13} /> Suspend
                          </>
                        ) : (
                          <>
                            <PlayCircle size={13} /> Activate
                          </>
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {schools.length === 0 && <div className="empty">No schools match your search or have been onboarded yet.</div>}
        </div>
      </Panel>
    </>
  );
}

function SchoolProfile({
  school,
  authUser,
  go,
  onToggleStatus,
  onOpenSchoolPortal,
}: {
  school: MappedSchool | null;
  authUser: User;
  go: (p: string) => void;
  onToggleStatus: (s: MappedSchool) => void;
  onOpenSchoolPortal: (s: MappedSchool) => void;
}) {
  const [activeTab, setActiveTab] = useState('Overview');
  const [details, setDetails] = useState<any>(null);

  useEffect(() => {
    if (!school) return;
    getSchoolOverviewCounts(school.recordId, authUser)
      .then(setDetails)
      .catch(() => setDetails(null));
  }, [school?.recordId]);

  if (!school) return <div className="panel">Select a school from the Schools list first.</div>;
  const summary = details?.summary;

  return (
    <>
      <div className="school-hero">
        <div className="school-photo" aria-hidden="true">
          <School size={42} />
        </div>
        <div className="school-identity">
          <h2>
            {school.name}{' '}
            <span className={`badge ${school.status === 'Active' ? 'green' : 'red'}`}>{school.status}</span>
          </h2>
          <p>
            {school.id} &nbsp; | &nbsp; {school.city} &nbsp; | &nbsp; {school.type} &nbsp; | &nbsp; Registered {school.createdAt || '—'}
          </p>
          <div className="contact-chips">
            <span>
              <UserRound size={12} /> {school.admin}
            </span>
            <span>
              <Phone size={12} /> {school.phone}
            </span>
            <span>
              <Mail size={12} /> {school.email}
            </span>
          </div>
        </div>
        <div className="hero-plan">
          <Crown size={18} />
          <span>
            {school.plan} ({school.billing})
          </span>
          <b>
            {money(school.amount)} / {school.billing.toLowerCase()}
          </b>
          <small>Next renewal: {school.renewal}</small>
          <div className="row-actions" style={{ marginTop: 6 }}>
            <button className="mini primary" onClick={() => onOpenSchoolPortal(school)}>
              Open Admin Portal
            </button>
            <button
              className={`mini ${school.rawStatus === 'ACTIVE' ? 'danger' : 'primary'}`}
              onClick={() => onToggleStatus(school)}
            >
              {school.rawStatus === 'ACTIVE' ? 'Suspend' : 'Activate'}
            </button>
          </div>
        </div>
      </div>

      <div className="tabs-row" role="tablist" aria-label="School profile sections">
        {['Overview', 'Students', 'Teachers', 'Finance', 'Transport', 'Hostel', 'Expenses', 'Subscription', 'Documents'].map((t) => (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === t}
            className={activeTab === t ? 'selected' : ''}
            onClick={() => setActiveTab(t)}
            key={t}
          >
            {t}
          </button>
        ))}
      </div>

      {activeTab === 'Overview' ? (
        <>
          <div className="stats-grid">
            <Stat icon={Users} label="Live Students" value={(summary?.studentsCount ?? school.students).toLocaleString('en-IN')} />
            <Stat icon={GraduationCap} label="Live Staff" value={summary?.staffCount ?? school.teachers} tone="cyan" />
            <Stat icon={Wallet} label="Fees Collected" value={money(summary?.feesCollected ?? 0)} tone="green" />
            <Stat icon={CalendarDays} label="Registered" value={school.createdAt || '—'} tone="violet" />
          </div>
          <Panel title="School Financial Records" icon={Wallet}>
            <div className="overview-line">
              <Wallet />
              <span>
                Collected Fees<strong>{money(summary?.feesCollected ?? 0)}</strong>
              </span>
              <em>Pending: {money(summary?.pendingFees ?? 0)}</em>
            </div>
            <div className="overview-line">
              <CreditCard />
              <span>
                Recorded Expenses<strong>{money(summary?.expenses ?? 0)}</strong>
              </span>
              <em>Pending Approvals: {summary?.pendingApprovals ?? 0}</em>
            </div>
          </Panel>
        </>
      ) : (
        <Panel
          title={`${activeTab} — ${school.name}`}
          icon={
            activeTab === 'Students'
              ? Users
              : activeTab === 'Teachers'
                ? GraduationCap
                : activeTab === 'Transport'
                  ? Bus
                  : activeTab === 'Hostel'
                    ? BedDouble
                    : activeTab === 'Finance' || activeTab === 'Expenses'
                      ? Wallet
                      : activeTab === 'Subscription'
                        ? Layers
                        : FileText
          }
        >
          <div className="table-scroll">
            {activeTab === 'Students' && (
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Name</th>
                    <th>Class</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(details?.students || []).map((st: any) => (
                    <tr key={st.id}>
                      <td>{st.payload?.admissionNo || st.id}</td>
                      <td>{st.payload?.name}</td>
                      <td>{st.payload?.className || '—'}</td>
                      <td>{st.status}</td>
                    </tr>
                  ))}
                  {!details?.students?.length && (
                    <tr>
                      <td colSpan={4} className="empty">
                        No student records added inside this school yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
            {activeTab === 'Teachers' && (
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Department</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(details?.staff || []).map((st: any) => (
                    <tr key={st.id}>
                      <td>{st.payload?.name}</td>
                      <td>{st.payload?.email}</td>
                      <td>{st.payload?.roleKey}</td>
                      <td>{st.payload?.departmentName || 'General'}</td>
                      <td>{st.status}</td>
                    </tr>
                  ))}
                  {!details?.staff?.length && (
                    <tr>
                      <td colSpan={5} className="empty">
                        No staff records added inside this school yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
            {activeTab === 'Finance' && (
              <div>
                <p className="muted">
                  Collected: {money(summary?.feesCollected ?? 0)} · Pending: {money(summary?.pendingFees ?? 0)} · Expenses: {money(summary?.expenses ?? 0)}
                </p>
                <button className="btn" onClick={() => go('Revenue & Reports')}>
                  Open platform reports
                </button>
              </div>
            )}
            {activeTab === 'Transport' && (
              <p className="muted">
                Active Buses: {summary?.transport?.activeBuses ?? 0} / {summary?.transport?.totalBuses ?? 0} · Assigned Students: {summary?.transport?.assignedStudents ?? 0}
              </p>
            )}
            {activeTab === 'Hostel' && (
              <p className="muted">
                Active Rooms: {summary?.hostel?.activeRooms ?? 0} · Occupied Beds: {summary?.hostel?.occupiedBeds ?? 0} / {summary?.hostel?.bedCapacity ?? 0}
              </p>
            )}
            {activeTab === 'Expenses' && (
              <p className="muted">Total recorded fund/school expenses: {money(summary?.expenses ?? 0)} ({details?.expenses?.length || 0} bills).</p>
            )}
            {activeTab === 'Subscription' && (
              <p className="muted">
                Current plan: {school.plan} ({school.billing}) — {money(school.amount)} · Renewal: {school.renewal}
              </p>
            )}
            {activeTab === 'Documents' && (
              <p className="muted">{details?.documents?.length || 0} isolated documents stored for this school.</p>
            )}
          </div>
        </Panel>
      )}
    </>
  );
}

function Subscriptions({ schools, plans, payments, revenueSeries, go }: any) {
  const active = schools.filter((s: MappedSchool) => s.status === 'Active').length;
  const expiring = schools.filter((s: MappedSchool) => s.status === 'Expiring Soon').length;
  const expired = schools.filter((s: MappedSchool) => s.status === 'Expired' || s.status === 'Suspended').length;
  const verifiedRev = payments.filter((p: any) => p.status === 'Verified').reduce((s: number, p: any) => s + p.amount, 0);

  return (
    <>
      <div className="stats-grid">
        <Stat icon={School} label="Total Schools" value={schools.length} />
        <Stat icon={Layers} label="Active Subscriptions" value={active} tone="cyan" />
        <Stat icon={AlertTriangle} label="Expiring Soon" value={expiring} tone="gold" />
        <Stat icon={LockKeyhole} label="Expired / Suspended" value={expired} tone="pink" />
      </div>
      <div className="dashboard-grid subscription-grid">
        <Panel title="School Subscriptions" icon={Layers}>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>School</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>Cycle</th>
                  <th>Expiry</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {schools.map((s: MappedSchool) => (
                  <tr key={s.recordId}>
                    <td>{s.name}</td>
                    <td>
                      <span className="badge">{s.plan}</span>
                    </td>
                    <td>{money(s.amount)}</td>
                    <td>{s.billing}</td>
                    <td>{s.renewal}</td>
                    <td>
                      <span className={`badge ${s.status === 'Active' ? 'green' : s.status === 'Expired' || s.status === 'Suspended' ? 'red' : 'yellow'}`}>
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Subscription Plans" icon={Crown}>
          <div className="plan-list">
            {plans.map((plan: SubscriptionPlan) => (
              <div className="plan-row" key={plan.id}>
                <CalendarDays size={18} />
                <span>
                  <b>
                    {plan.name} · {plan.billingCycle}
                  </b>
                  <small>{schools.filter((s: MappedSchool) => s.plan === plan.name).length} schools</small>
                </span>
                <strong>{money(plan.price)}</strong>
              </div>
            ))}
          </div>
        </Panel>
      </div>
      <div className="dashboard-grid lower-grid">
        <Panel title="Verified Revenue" icon={BarChart3}>
          <div className="revenue-number">
            {money(verifiedRev)} <span>Verified</span>
          </div>
          {revenueSeries.some((item: any) => item.v > 0) ? (
            <ResponsiveContainer width="100%" height={160}>
              <AreaChart data={revenueSeries}>
                <Area dataKey="v" stroke="#20c9ff" fill="#20c9ff" fillOpacity={0.2} />
                <XAxis dataKey="m" stroke="#8194bd" />
                <Tooltip />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="empty">No verified revenue history is stored yet.</div>
          )}
        </Panel>
        <Panel
          title="Recent Payment Requests (UTR Verification)"
          icon={FileText}
          action={
            <button className="text-link" onClick={() => go('Payments & UTR')}>
              View All →
            </button>
          }
        >
          <p className="muted">Review payment references and activate plans after manual confirmation.</p>
          <button className="btn primary" onClick={() => go('Payments & UTR')}>
            Open UTR Verification
          </button>
        </Panel>
      </div>
    </>
  );
}

function Payments({ payments, verify, query, setQuery }: any) {
  const [tab, setTab] = useState('All Payments');
  const verified = payments.filter((p: any) => p.status === 'Verified');
  const received = verified.reduce((s: number, p: any) => s + p.amount, 0);
  const pending = payments.filter((p: any) => p.status === 'Pending').length;
  const rejected = payments.filter((p: any) => p.status === 'Rejected').length;

  return (
    <>
      <div className="stats-grid">
        <Stat icon={Wallet} label="Verified Total" value={money(received)} />
        <Stat icon={Clock3} label="Pending Verification" value={pending} tone="gold" />
        <Stat icon={CheckCircle2} label="Verified Payments" value={verified.length} tone="green" />
        <Stat icon={XCircle} label="Rejected Requests" value={rejected} tone="pink" />
      </div>
      <Panel title="Payment Requests & UTR Verification" icon={ShieldCheck}>
        <div className="page-toolbar inner">
          <div className="filter-tabs">
            {['All Payments', 'Pending', 'Verified', 'Rejected'].map((t) => (
              <button className={tab === t ? 'selected' : ''} onClick={() => setTab(t)} key={t}>
                {t}
              </button>
            ))}
          </div>
          <div className="table-search">
            <Search size={15} />
            <input placeholder="Search school or UTR..." value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>School Name</th>
                <th>Plan</th>
                <th>Amount</th>
                <th>UTR Number</th>
                <th>Payment Mode</th>
                <th>Submitted</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {payments
                .filter(
                  (p: any) =>
                    (tab === 'All Payments' || p.status === tab) &&
                    `${p.school} ${p.utr}`.toLowerCase().includes(query.toLowerCase()),
                )
                .map((p: any) => (
                  <tr key={p.id}>
                    <td>{p.school}</td>
                    <td>
                      <span className="badge">{p.plan}</span>
                    </td>
                    <td>{money(p.amount)}</td>
                    <td>{p.utr}</td>
                    <td>{p.method}</td>
                    <td>{p.submitted}</td>
                    <td>
                      <span className={`badge ${p.status === 'Verified' ? 'green' : p.status === 'Rejected' ? 'red' : 'yellow'}`}>
                        {p.status}
                      </span>
                    </td>
                    <td>
                      {p.status === 'Pending' ? (
                        <div className="row-actions">
                          <button className="mini primary" onClick={() => verify(p, 'Verified')}>
                            <Check size={13} /> Verify
                          </button>
                          <button className="mini danger" onClick={() => verify(p, 'Rejected')}>
                            <X size={13} /> Reject
                          </button>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {payments.length === 0 && <div className="empty">No subscription payment requests submitted yet.</div>}
        </div>
      </Panel>
      <div className="notice">
        <AlertTriangle size={16} /> UTR verification is a manual review. Confirm the reference with the school before approving.
      </div>
    </>
  );
}

function Reports({ schools, payments, revenueSeries, revenueByPlan }: any) {
  const received = payments.filter((p: any) => p.status === 'Verified').reduce((s: number, p: any) => s + p.amount, 0);
  const students = schools.reduce((s: number, x: MappedSchool) => s + x.students, 0);
  const teachers = schools.reduce((s: number, x: MappedSchool) => s + x.teachers, 0);
  const planTotal = revenueByPlan.reduce((s: number, p: any) => s + p.revenue, 0);

  return (
    <>
      <div className="page-toolbar">
        <span className="muted">Report totals are calculated live from Cloud Firestore records.</span>
        <button
          className="btn"
          onClick={() =>
            downloadCsv(
              'platform-schools-report',
              ['Registration No', 'School Name', 'Plan', 'Billing', 'Amount', 'Status'],
              schools.map((s: MappedSchool) => [s.id, s.name, s.plan, s.billing, s.amount, s.status]),
            )
          }
        >
          <Download size={15} /> Export CSV
        </button>
      </div>
      <div className="stats-grid">
        <Stat icon={Wallet} label="Verified Revenue" value={money(received)} />
        <Stat icon={School} label="Total Schools" value={schools.length} tone="cyan" />
        <Stat icon={Users} label="Total Students" value={students.toLocaleString('en-IN')} tone="purple" />
        <Stat icon={GraduationCap} label="Total Teachers" value={teachers.toLocaleString('en-IN')} tone="violet" />
      </div>
      <div className="dashboard-grid report-grid">
        <Panel title="Revenue Trend" icon={TrendingUp}>
          {revenueSeries.some((item: any) => item.v > 0) ? (
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={revenueSeries}>
                <CartesianGrid stroke="#1b3159" strokeDasharray="3 4" />
                <XAxis dataKey="m" stroke="#8194bd" />
                <YAxis stroke="#8194bd" />
                <Tooltip />
                <Line dataKey="v" stroke="#20c9ff" strokeWidth={3} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="empty">No verified revenue history is stored yet.</div>
          )}
        </Panel>
        <Panel title="Verified Revenue by Plan" icon={Layers}>
          <div className="plan-revenue">
            {revenueByPlan.map((plan: any) => {
              const percent = planTotal ? `${Math.round((plan.revenue / planTotal) * 100)}%` : '0%';
              return (
                <div key={plan.id}>
                  <span>
                    {plan.name} · {plan.billingCycle}
                  </span>
                  <b>{money(plan.revenue)}</b>
                  <em>{percent}</em>
                  <div className="progress">
                    <i style={{ width: percent }} />
                  </div>
                </div>
              );
            })}
            {!revenueByPlan.length && <div className="empty">No verified payments recorded yet.</div>}
          </div>
        </Panel>
      </div>
    </>
  );
}

function UsersPage({ schools }: { schools: MappedSchool[] }) {
  return (
    <Panel title="Primary School Administrators" icon={Users}>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Admin Name</th>
              <th>Admin Email</th>
              <th>School</th>
              <th>School Status</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {schools.map((s) => (
              <tr key={s.recordId}>
                <td>{s.admin}</td>
                <td>{s.adminEmail}</td>
                <td>{s.name}</td>
                <td>
                  <span className={`badge ${s.status === 'Active' ? 'green' : 'red'}`}>{s.status}</span>
                </td>
                <td>{s.createdAt}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!schools.length && <div className="empty">No school administrators provisioned yet.</div>}
      </div>
    </Panel>
  );
}

function Permissions({ schools }: { schools: MappedSchool[] }) {
  const permCols = ['schools.manage', 'subscriptions.verify', 'students.isolate', 'payroll.audit', 'settings.platform'];
  const roles = [
    { name: 'Super Admin', users: 1, perms: ['schools.manage', 'subscriptions.verify', 'students.isolate', 'payroll.audit', 'settings.platform'] },
    { name: 'School Admin', users: schools.length, perms: ['students.isolate', 'payroll.audit'] },
    { name: 'Staff / Teacher', users: 'Per school', perms: ['students.isolate'] },
    { name: 'Parent / Guardian', users: 'Per school', perms: ['students.isolate'] },
  ];
  return (
    <Panel title="Platform Roles & Tenant Isolation Policies" icon={ShieldCheck}>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Role</th>
              {permCols.map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.name}>
                <td>
                  <b>{r.name}</b>
                  <small className="cell-sub">{r.users} accounts</small>
                </td>
                {permCols.map((k) => (
                  <td key={k}>
                    <input type="checkbox" disabled checked={r.perms.includes(k)} aria-label={`${r.name}: ${k}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="notice">
        <ShieldCheck size={16} /> Custom granular role matrices inside each school are managed by that school's School Admin.
      </div>
    </Panel>
  );
}

function Plans({
  plans,
  schools,
  onRefresh,
  notify,
}: {
  plans: SubscriptionPlan[];
  schools: MappedSchool[];
  onRefresh: () => Promise<void>;
  notify: (msg: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [cycle, setCycle] = useState<'Monthly' | 'Quarterly' | 'Yearly'>('Monthly');
  const [price, setPrice] = useState('12000');
  const [limit, setLimit] = useState('1000');

  const active = plans.filter((p) => p.isActive).length;
  const average = plans.length ? plans.reduce((t, p) => t + Number(p.price), 0) / plans.length : 0;

  async function addPlan(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await saveSubscriptionPlan({
      id: `plan_${Date.now().toString(36)}`,
      name: name.trim(),
      billingCycle: cycle,
      price: Number(price) || 0,
      studentLimit: limit ? Number(limit) : null,
      moduleAccess: ['*'],
      isActive: true,
      isNew: true,
    });
    setName('');
    setCreating(false);
    await onRefresh();
    notify('Subscription plan saved.');
  }

  return (
    <>
      <div className="stats-grid">
        <Stat icon={Layers} label="Active Plans" value={active} />
        <Stat icon={Users} label="School Subscriptions" value={schools.length} tone="cyan" />
        <Stat icon={CircleDollarSign} label="Average Plan Value" value={money(average)} tone="purple" />
        <Stat icon={TrendingUp} label="Plans in Firestore" value={plans.length} tone="green" />
      </div>
      <Panel
        title="Subscription Plans"
        icon={Crown}
        action={
          <button className="mini primary" onClick={() => setCreating((v) => !v)}>
            <Plus size={13} /> {creating ? 'Close' : 'Add Plan'}
          </button>
        }
      >
        {creating && (
          <form className="form-grid" style={{ marginBottom: 16 }} onSubmit={addPlan}>
            <label>
              Plan Name
              <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Growth" />
            </label>
            <label>
              Billing Cycle
              <select value={cycle} onChange={(e) => setCycle(e.target.value as any)}>
                <option>Monthly</option>
                <option>Quarterly</option>
                <option>Yearly</option>
              </select>
            </label>
            <label>
              Price (₹)
              <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} required />
            </label>
            <label>
              Student Limit
              <input type="number" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="Leave blank for unlimited" />
            </label>
            <div style={{ display: 'flex', alignItems: 'end' }}>
              <button className="btn primary" type="submit">
                Save Plan
              </button>
            </div>
          </form>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Plan</th>
                <th>Billing cycle</th>
                <th>Price</th>
                <th>Student limit</th>
                <th>Schools</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.billingCycle}</td>
                  <td>{money(p.price)}</td>
                  <td>{p.studentLimit ?? 'Unlimited'}</td>
                  <td>{schools.filter((s) => s.plan === p.name).length}</td>
                  <td>
                    <span className={`badge ${p.isActive ? 'green' : 'red'}`}>{p.isActive ? 'Active' : 'Inactive'}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

function Notifications({
  notifications,
  markRead,
}: {
  notifications: PlatformNotification[];
  markRead: (id: string) => void;
}) {
  return (
    <Panel title="Platform Notifications" icon={BellRing}>
      <div className="notification-list">
        {notifications.map((n) => (
          <div className="notification-row" key={n.id}>
            <div className="notice-icon">
              <BellRing size={17} />
            </div>
            <div>
              <b>{n.title}</b>
              <p>{n.body}</p>
              <small>
                {n.schoolName ? `${n.schoolName} · ` : ''}
                {new Date(tsToIso(n.createdAt)).toLocaleString('en-IN')}
              </small>
            </div>
            {!n.readAt && (
              <button className="mini" onClick={() => markRead(n.id)}>
                Mark read
              </button>
            )}
          </div>
        ))}
        {notifications.length === 0 && <div className="empty">No notifications have been recorded.</div>}
      </div>
    </Panel>
  );
}

function Logs({ events = [], system = false }: { events?: PlatformAuditLog[]; system?: boolean }) {
  if (system) {
    return (
      <Panel title="System Status" icon={Activity}>
        <div className="backup-card">
          <Activity size={34} />
          <h2>Cloud Firestore Multi-Tenant Rules Active</h2>
          <p className="muted">All school operations execute directly under tenant-isolated security rules and authenticated Firebase identities.</p>
        </div>
      </Panel>
    );
  }
  return (
    <Panel title="Audit Trail" icon={ScrollText}>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Event</th>
              <th>Actor</th>
              <th>School</th>
              <th>Target</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {events.map((ev) => (
              <tr key={ev.id}>
                <td>{ev.action}</td>
                <td>{ev.actorName || 'System'}</td>
                <td>{ev.schoolName || 'Platform'}</td>
                <td>
                  {ev.targetType}
                  {ev.targetId ? ` · ${ev.targetId}` : ''}
                </td>
                <td>{new Date(tsToIso(ev.createdAt)).toLocaleString('en-IN')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {events.length === 0 && <div className="empty">No audit events have been recorded yet.</div>}
      </div>
    </Panel>
  );
}

function Backup({ schools, payments, plans }: { schools: SchoolRecord[]; payments: PlatformPayment[]; plans: SubscriptionPlan[] }) {
  const exportSnapshot = () => {
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), schools, payments, plans }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `schooldesk-platform-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Panel title="Platform Persistence & Export" icon={Database}>
      <div className="backup-card">
        <Database size={34} />
        <h2>Cloud Firestore Persistent Storage Active</h2>
        <p className="muted">
          {schools.length} schools, {payments.length} payment records, and {plans.length} subscription plans are stored safely in Cloud Firestore.
        </p>
        <button className="btn primary" style={{ marginTop: 12 }} onClick={exportSnapshot}>
          <Download size={15} /> Download JSON Snapshot
        </button>
      </div>
    </Panel>
  );
}

function SettingsPage({
  authUser,
  settings,
  onSaved,
  notify,
}: {
  authUser: User;
  settings: PlatformSettings | null;
  onSaved: () => Promise<void>;
  notify: (m: string) => void;
}) {
  const [form, setForm] = useState({
    platformName: settings?.platformName || 'School Office Suite',
    supportEmail: settings?.supportEmail || '',
    supportPhone: settings?.supportPhone || '',
    defaultTimezone: settings?.defaultTimezone || 'Asia/Kolkata',
    currency: settings?.currency || 'INR',
    receiptPrefix: settings?.receiptPrefix || 'REC',
    maintenanceMode: Boolean(settings?.maintenanceMode),
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (settings) {
      setForm({
        platformName: settings.platformName || 'School Office Suite',
        supportEmail: settings.supportEmail || '',
        supportPhone: settings.supportPhone || '',
        defaultTimezone: settings.defaultTimezone || 'Asia/Kolkata',
        currency: settings.currency || 'INR',
        receiptPrefix: settings.receiptPrefix || 'REC',
        maintenanceMode: Boolean(settings.maintenanceMode),
      });
    }
  }, [settings]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await savePlatformSettings(authUser, form);
      await onSaved();
      notify('Platform settings saved to Cloud Firestore.');
    } catch (err: any) {
      notify(err?.message || 'Unable to save platform settings.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Platform Configuration" icon={Settings}>
      <form className="form-grid" onSubmit={save}>
        <label>
          Platform Name
          <input value={form.platformName} onChange={(e) => setForm({ ...form, platformName: e.target.value })} required />
        </label>
        <label>
          Support Email
          <input type="email" value={form.supportEmail} onChange={(e) => setForm({ ...form, supportEmail: e.target.value })} />
        </label>
        <label>
          Support Phone
          <input value={form.supportPhone} onChange={(e) => setForm({ ...form, supportPhone: e.target.value })} />
        </label>
        <label>
          Default Timezone
          <input value={form.defaultTimezone} onChange={(e) => setForm({ ...form, defaultTimezone: e.target.value })} required />
        </label>
        <label>
          Currency
          <input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
        </label>
        <label>
          Receipt Prefix
          <input value={form.receiptPrefix} onChange={(e) => setForm({ ...form, receiptPrefix: e.target.value })} />
        </label>
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            style={{ width: 16, height: 16 }}
            checked={form.maintenanceMode}
            onChange={(e) => setForm({ ...form, maintenanceMode: e.target.checked })}
          />
          Maintenance Mode
        </label>
        <div className="modal-actions" style={{ gridColumn: '1 / -1' }}>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save Platform Settings'}
          </button>
        </div>
      </form>
    </Panel>
  );
}

function CreateSchoolModal({ close, schoolForm, setSchoolForm, addSchool, saving }: any) {
  const set = (k: string, v: string) => setSchoolForm({ ...schoolForm, [k]: v });
  return (
    <div className="modal-backdrop" onMouseDown={close}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <small>School Office Suite</small>
            <h2>Onboard New School</h2>
          </div>
          <button onClick={close} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>
        <div className="stepper">
          <span className="on">1 &nbsp; School Details</span>
          <span>2 &nbsp; Admin &amp; Permissions</span>
          <span>3 &nbsp; Review &amp; Onboard</span>
        </div>
        <div className="form-grid">
          <label>
            School Name *
            <input value={schoolForm.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Green Valley International School" />
          </label>
          <label>
            Registration Number *
            <input value={schoolForm.reg} onChange={(e) => set('reg', e.target.value)} placeholder="SCH/REG/2026/001" />
          </label>
          <label>
            School Type *
            <select value={schoolForm.type} onChange={(e) => set('type', e.target.value)}>
              <option>CBSE</option>
              <option>ICSE</option>
              <option>RBSE</option>
              <option>State Board</option>
              <option>Other</option>
            </select>
          </label>
          <label className="span2">
            Address *
            <input value={schoolForm.address} onChange={(e) => set('address', e.target.value)} placeholder="Complete school address" />
          </label>
          <label>
            City *
            <input
              list="school-cities"
              value={schoolForm.city}
              onChange={(e) => set('city', e.target.value)}
              placeholder="Start typing a city"
              required
            />
            <datalist id="school-cities">
              {(indiaCities[schoolForm.state] || []).map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label>
            State *
            <select
              value={schoolForm.state}
              onChange={(e) => setSchoolForm({ ...schoolForm, state: e.target.value, city: '' })}
              required
            >
              <option value="">Choose a state</option>
              {indiaStates.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </label>
          <label>
            PIN Code *
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={schoolForm.pin}
              onChange={(e) => set('pin', e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="302001"
              required
            />
          </label>
          <label>
            Phone Number *
            <input
              type="tel"
              inputMode="numeric"
              maxLength={10}
              value={schoolForm.phone}
              onChange={(e) => set('phone', e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="9876543210"
              required
            />
          </label>
          <label>
            Email Address *
            <input type="email" value={schoolForm.email} onChange={(e) => set('email', e.target.value)} placeholder="school@example.com" required />
          </label>
          <label>
            Principal Name
            <input value={schoolForm.principal} onChange={(e) => set('principal', e.target.value)} placeholder="Principal name" />
          </label>
          <label>
            Total Students
            <input type="number" value={schoolForm.students} onChange={(e) => set('students', e.target.value)} placeholder="0" />
          </label>
          <label>
            Total Teachers
            <input type="number" value={schoolForm.teachers} onChange={(e) => set('teachers', e.target.value)} placeholder="0" />
          </label>
          <label>
            Subscription Plan
            <select value={schoolForm.plan} onChange={(e) => set('plan', e.target.value)}>
              <option>Standard</option>
              <option>Pro</option>
              <option>Enterprise</option>
            </select>
          </label>
          <label>
            Billing Cycle
            <select value={schoolForm.billing} onChange={(e) => set('billing', e.target.value)}>
              <option>Monthly</option>
              <option>Quarterly</option>
              <option>Yearly</option>
            </select>
          </label>
          <label>
            Plan Amount (₹)
            <input type="number" value={schoolForm.amount} onChange={(e) => set('amount', e.target.value)} />
          </label>
        </div>

        <div className="section-divider">
          <UserPlus size={16} /> Create Primary School Admin <span>Mandatory</span>
        </div>
        <div className="form-grid">
          <label>
            Admin Full Name *
            <input value={schoolForm.adminName} onChange={(e) => set('adminName', e.target.value)} placeholder="e.g. Rajesh Sharma" required />
          </label>
          <label>
            Admin Email *
            <input type="email" value={schoolForm.adminEmail} onChange={(e) => set('adminEmail', e.target.value)} placeholder="admin@school.edu" required />
          </label>
          <label>
            Admin Phone *
            <input
              type="tel"
              inputMode="numeric"
              maxLength={10}
              value={schoolForm.adminPhone}
              onChange={(e) => set('adminPhone', e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="9876543210"
              required
            />
          </label>
          <label>
            Temporary Password *
            <input
              type="password"
              value={schoolForm.adminPassword}
              onChange={(e) => set('adminPassword', e.target.value)}
              placeholder="At least 10 characters"
              required
            />
          </label>
        </div>

        <div className="form-note">
          <ShieldCheck size={16} /> School, primary administrator, default role matrix, and trial subscription are saved atomically in Cloud Firestore.
        </div>

        <div className="modal-actions">
          <button className="btn" type="button" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" type="button" disabled={saving} onClick={addSchool}>
            {saving ? 'Provisioning…' : 'Create School & Admin'} <ArrowUpRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
