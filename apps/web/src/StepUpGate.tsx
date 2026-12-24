import React from 'react';

const StepUpPage = React.lazy(() => import('./StepUpPage.js'));

// The app's /step-up page renders alone, outside the main shell.
export function StepUpGate({ children }: { children: React.ReactNode }): JSX.Element {
  if (window.location.pathname !== '/step-up') return <>{children}</>;
  return (
    <React.Suspense fallback={null}>
      <StepUpPage />
    </React.Suspense>
  );
}
