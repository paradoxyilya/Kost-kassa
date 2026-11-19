import { Redirect } from "expo-router";
import { useSession } from "../src/session";
export default function Index() {
  const s = useSession();
  return (
    <Redirect
      href={
        !s.me ? "/login" : !s.organizationChosen ? "/organizations" : "/(tabs)"
      }
    />
  );
}
