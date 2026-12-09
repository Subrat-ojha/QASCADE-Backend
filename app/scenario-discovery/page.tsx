import { Suspense } from "react";
import ScenarioDiscovery from "../qascade/ScenarioDiscovery";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><ScenarioDiscovery /></Suspense>;
}
