import React, { useState, useRef, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import styles from './Layout.module.css';
import { User, LogOut, ChevronDown, BriefcaseBusiness, ClipboardCheck, LayoutDashboard, Mic2, PhoneCall } from 'lucide-react';
import { useStore } from '../../store/useStore';

const navigation = [
  {
    label: 'Overview',
    to: '/dashboard-home',
    icon: LayoutDashboard,
    match: ['/dashboard-home'],
  },
  {
    label: 'Hiring',
    to: '/dashboard',
    icon: BriefcaseBusiness,
    match: ['/dashboard', '/project', '/candidates'],
    links: [
      { label: 'Projects', to: '/dashboard' },
      { label: 'Candidates', to: '/candidates' },
    ],
  },
  {
    label: 'Screening',
    to: '/cv-evaluator',
    icon: ClipboardCheck,
    match: ['/cv-evaluator', '/evaluation-criteria'],
    links: [
      { label: 'CV evaluator', to: '/cv-evaluator' },
      { label: 'Criteria', to: '/evaluation-criteria' },
    ],
  },
  {
    label: 'AI Call Logs',
    to: '/ai-calling',
    icon: PhoneCall,
    match: ['/ai-calling'],
  },
  {
    label: 'Interviews',
    to: '/ai-interviewer',
    icon: Mic2,
    match: ['/ai-interviewer', '/interview-recordings', '/interview-sets'],
    links: [
      { label: 'AI interviews', to: '/ai-interviewer' },
      { label: 'Recordings', to: '/interview-recordings' },
      { label: 'Interview sets', to: '/interview-sets' },
    ],
  },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [hoveredNav, setHoveredNav] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const fullName =
    user?.user_metadata?.full_name ??
    user?.user_metadata?.name ??
    user?.email?.split('@')[0] ??
    'User';
  const firstName = fullName.split(' ')[0];
  const initials = fullName
    .split(' ')
    .map((n: string) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSignOut = async () => {
    setDropdownOpen(false);
    await signOut();
    navigate('/login');
  };

  return (
    <div className={styles.container}>
      <header className={styles.topnav}>
        <Link to="/dashboard-home" className={styles.logoBox} aria-label="Go to dashboard overview">
          <span className={styles.logoMark}>AI</span>
          <span className={styles.logoText}>Recruit</span>
        </Link>

        <nav className={styles.nav} aria-label="Primary navigation">
          {navigation.map((item) => {
            const Icon = item.icon;
            const isActive = item.match.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`));
            return (
              <div 
                className={styles.navGroup} 
                key={item.label}
                onMouseEnter={() => setHoveredNav(item.label)}
                onMouseLeave={() => setHoveredNav(null)}
                onFocus={() => setHoveredNav(item.label)}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) {
                    setHoveredNav(null);
                  }
                }}
              >
                <Link
                  to={item.to}
                  className={`${styles.navItem} ${isActive ? styles.navItemActive : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                  {item.links && <ChevronDown size={13} className={styles.navChevron} />}
                </Link>
                {item.links && (
                  <div className={`${styles.navMenu} ${hoveredNav === item.label ? styles.navMenuOpen : ''}`}>
                    {item.links.map((link) => (
                      <Link
                        key={link.to}
                        to={link.to}
                        onClick={() => setHoveredNav(null)}
                        className={`${styles.navMenuItem} ${location.pathname === link.to ? styles.navMenuItemActive : ''}`}
                      >
                        {link.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Profile dropdown */}
        <div className={styles.actions}>
          <div className={styles.profileWrap} ref={dropdownRef}>
            <button
              className={styles.profileTrigger}
              onClick={() => setDropdownOpen((o) => !o)}
              aria-expanded={dropdownOpen}
            >
              <div className={styles.profileAvatar}>{initials}</div>
              <span className={styles.profileName}>{firstName}</span>
              <ChevronDown size={14} className={`${styles.chevron} ${dropdownOpen ? styles.chevronOpen : ''}`} />
            </button>

            {dropdownOpen && (
              <div className={styles.dropdown}>
                <div className={styles.dropdownHeader}>
                  <div className={styles.dropdownAvatar}>{initials}</div>
                  <div className={styles.dropdownUserInfo}>
                    <span className={styles.dropdownName}>{fullName}</span>
                    <span className={styles.dropdownEmail}>{user?.email ?? ''}</span>
                  </div>
                </div>
                <div className={styles.dropdownDivider} />
                <button
                  className={styles.dropdownItem}
                  onClick={() => { setDropdownOpen(false); navigate('/profile'); }}
                >
                  <User size={15} />
                  Profile
                </button>
                <div className={styles.dropdownDivider} />
                <button
                  className={`${styles.dropdownItem} ${styles.dropdownItemDanger}`}
                  onClick={handleSignOut}
                >
                  <LogOut size={15} />
                  Log Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.content}>
          {children}
        </div>
      </main>
    </div>
  );
}
