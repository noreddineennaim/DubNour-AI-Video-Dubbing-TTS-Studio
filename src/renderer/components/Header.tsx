type HeaderProps = {
  title: string;
  subtitle: string;
};

const Header = ({ title, subtitle }: HeaderProps) => {
  return (
    <header className="header">
      <div>
        <p className="header-title">{title}</p>
        <p className="header-subtitle">{subtitle}</p>
      </div>
      <div className="header-status">
        <span className="status-dot" aria-hidden="true" />
        <span className="status-text">Ready</span>
      </div>
    </header>
  );
};

export default Header;
