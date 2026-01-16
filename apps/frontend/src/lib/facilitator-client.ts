// Where: apps/frontend/src/lib/facilitator-client.ts
// What: Actor factory for the facilitator canister.
// Why: centralize canister access and avoid repeated agent setup.
import { Actor, HttpAgent, type ActorSubclass } from "@dfinity/agent";
import { Principal } from "@dfinity/principal";
import { idlFactory, type _SERVICE } from "@/lib/facilitator.idl";
import { clientEnv } from "@/lib/env";

let cachedActor: ActorSubclass<_SERVICE> | null = null;

export async function getFacilitatorActor(): Promise<ActorSubclass<_SERVICE>> {
  if (cachedActor) {
    return cachedActor;
  }

  const { NEXT_PUBLIC_FACILITATOR_CANISTER_ID, NEXT_PUBLIC_IC_HOST } = clientEnv;
  const agent = new HttpAgent({ host: NEXT_PUBLIC_IC_HOST });

  if (process.env.NODE_ENV !== "production") {
    try {
      await agent.fetchRootKey();
    } catch (error) {
      console.warn("Failed to fetch root key; running against mainnet?");
    }
  }

  cachedActor = Actor.createActor<_SERVICE>(idlFactory, {
    agent,
    canisterId: Principal.fromText(NEXT_PUBLIC_FACILITATOR_CANISTER_ID),
  });

  return cachedActor;
}

export function invalidateFacilitatorActor() {
  cachedActor = null;
}
