import React from 'react';
import { StepUpHost } from './StepUpModal.js';

const StepUpPage = React.lazy(() => import('./StepUpPage.js'));

// /step-up renders alone; elsewhere one dialog host serves every route.
export function StepUpGate({ children }: { children: React.ReactNode }): JSX.Element {
  if (window.location.pathname !== '/step-up') {
    return (
      <>
        {children}
        <StepUpHost />
      </>
    );
  }
  return (
    <React.Suspense fallback={null}>
      <StepUpPage />
    </React.Suspense>
  );
}
