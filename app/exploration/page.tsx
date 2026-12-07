import { Suspense } from "react";
import Exploration from "../qascade/Exploration";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Exploration /></Suspense>;
}
