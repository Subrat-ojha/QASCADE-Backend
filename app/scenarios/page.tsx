import { Suspense } from "react";
import Scenarios from "../qascade/Scenarios";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Scenarios /></Suspense>;
}
