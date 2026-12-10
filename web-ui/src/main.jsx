import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app/App.jsx'
import { LanguageProvider } from './shared/ui.jsx'
import './styles.css'

createRoot(document.getElementById('root')).render(<BrowserRouter><LanguageProvider><App /></LanguageProvider></BrowserRouter>)
