import { PageHeader, Panel } from '../components/ui';

export default function BrowserEvaluationPage(){
  return <div className="space-y-4">
    <PageHeader title="Testing and Evaluation" description="Review how a labelled replay measures a detector." />
    <Panel className="space-y-3 p-5">
      <h2 className="font-semibold">Labelled replay in Local Python Mode</h2>
      <p className="text-sm text-ev-muted">Recorded video replay, progress, annotation alignment, confusion matrices and report export are available in the local Python application. This browser mode does not request or upload recordings.</p>
      <details className="text-sm"><summary className="cursor-pointer font-semibold">How the evaluation works</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-ev-muted">
          <li>Label the time intervals for each observation in a consented clip.</li>
          <li>Pair each valid prediction with the corresponding labels at its media timestamp.</li>
          <li>Count true and false positives and negatives before calculating rates. A metric with no valid denominator is undefined.</li>
        </ol>
      </details>
    </Panel>
  </div>;
}
