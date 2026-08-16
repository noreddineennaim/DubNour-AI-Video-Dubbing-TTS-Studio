import { useState } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import MainPage from './pages/MainPage';
import SettingsPage from './pages/SettingsPage';

export type PageId = 'main' | 'settings';

const App = () => {
  const [activePage, setActivePage] = useState<PageId>('main');
  // Render pages directly so Vite React Fast Refresh updates reliably
  const mainView = <MainPage />;
  const settingsView = <SettingsPage />;

  return (
    <div className="app-shell">
      <Sidebar active={activePage} onNavigate={setActivePage} />
      <div className="main-area">
        <Header title="Dub Nour" subtitle="Video dubbing workflow" />
        <main className="content">
          <div style={{ display: activePage === 'main' ? 'block' : 'none' }}>
            {mainView}
          </div>
          <div style={{ display: activePage === 'settings' ? 'block' : 'none' }}>
            {settingsView}
          </div>
        </main>
      </div>
    </div>
  );
};

export default App;
