import { Suspense } from "react";
import Executions from "../qascade/Executions";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Executions /></Suspense>;
}
