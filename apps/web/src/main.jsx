import React, { Component } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

class ApplicationBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <main className="main" role="alert"><h1>BullionIQ could not open</h1><p>Refresh to try again. Your saved account data has not been cleared.</p><button className="refresh" onClick={()=>window.location.reload()}>Reload BullionIQ</button></main>;
    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode><ApplicationBoundary><App /></ApplicationBoundary></React.StrictMode>
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/offline.js').catch(()=>{ /* online-only browser */ });
}
