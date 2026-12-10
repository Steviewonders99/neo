import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { restoreWorkspace } from './state/store'
import './styles.css'

void restoreWorkspace().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
})
