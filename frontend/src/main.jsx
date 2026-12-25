import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import './styles.css';
import './overrides.css';
import './landing-overrides.css';
import './reference-overrides.css';
import './employer.css';
import './recruiter-agent.css';
import './backdrop/backdrop.css';
import './header.css';
import './motion.css';
import { startMotion } from './motion';

startMotion();

createRoot(document.getElementById('root')).render(
  <React.StrictMode><BrowserRouter><AuthProvider><App /></AuthProvider></BrowserRouter></React.StrictMode>,
);
