import { PageId } from '../App';

type SidebarProps = {
  active: PageId;
  onNavigate: (page: PageId) => void;
};

const navItems: Array<{ id: PageId; label: string }> = [
  { id: 'main', label: 'Main' },
  { id: 'settings', label: 'Settings' },
];

const Sidebar = ({ active, onNavigate }: SidebarProps) => {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">DN</div>
        <div>
          <p className="brand-title">Dub Nour</p>
          <p className="brand-subtitle">Creator Suite</p>
        </div>
      </div>
      <nav className="nav">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={active === item.id ? 'nav-item active' : 'nav-item'}
            aria-current={active === item.id ? 'page' : undefined}
            onClick={() => onNavigate(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div className="sidebar-footer">
        <p className="sidebar-footnote">Secure IPC enabled</p>
      </div>
    </aside>
  );
};

export default Sidebar;
