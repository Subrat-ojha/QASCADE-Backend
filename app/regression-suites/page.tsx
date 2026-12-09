import { Suspense } from "react";
import RegressionSuites from "../qascade/RegressionSuites";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><RegressionSuites /></Suspense>;
}
