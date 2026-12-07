import { Suspense } from "react";
import Bugs from "../qascade/Bugs";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Bugs /></Suspense>;
}
