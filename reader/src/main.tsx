import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { initializeReaderProgressBridge } from '../../src/lib/readerProgressBridge.js';
void initializeReaderProgressBridge().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
}).catch(() => { document.getElementById('root')!.textContent = '本机阅读记录暂时无法读取，请保留网站数据后刷新重试。'; });
