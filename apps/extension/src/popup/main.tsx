import { createRoot } from 'react-dom/client';
import '@fontsource-variable/ibm-plex-sans/wght.css';
import '@fontsource/ibm-plex-mono/400.css';
import './popup.css';
import { applyTheme } from '@web/lib/config';
import { useStore } from '@web/lib/store';
import { Popup } from './Popup';

applyTheme(useStore.getState().prefs.theme);
createRoot(document.getElementById('root')!).render(<Popup />);
