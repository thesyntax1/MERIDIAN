import { authenticationMethods, type PlatformAdapter } from "./contracts";
import { integrationResources, type IntegrationResource } from "./model";

const providerIdPattern = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const marketPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const extensionFieldPattern = /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/;

export class AdapterRegistryError extends Error {
  constructor(readonly code: "invalid_provider_id" | "invalid_adapter" | "duplicate_provider" | "adapter_not_registered") {
    super(code);
    this.name = "AdapterRegistryError";
  }
}

function unique(values: readonly string[]) {
  return new Set(values).size === values.length;
}

/** Construct explicitly with implemented adapters; the platform catalog is not a connector registry. */
export class AdapterRegistry {
  private readonly byProvider = new Map<string, PlatformAdapter>();

  constructor(adapters: readonly PlatformAdapter[] = []) {
    for (const adapter of adapters) this.register(adapter);
  }

  register(adapter: PlatformAdapter) {
    if (!adapter || typeof adapter.providerId !== "string" || !providerIdPattern.test(adapter.providerId)) throw new AdapterRegistryError("invalid_provider_id");
    if (this.byProvider.has(adapter.providerId)) throw new AdapterRegistryError("duplicate_provider");
    if (typeof adapter.adapterVersion !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/.test(adapter.adapterVersion)
      || !(adapter.apiVersion === null || (typeof adapter.apiVersion === "string" && /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/.test(adapter.apiVersion)))
      || !Array.isArray(adapter.authentication) || adapter.authentication.length === 0
      || !unique(adapter.authentication) || adapter.authentication.some((method) => !authenticationMethods.includes(method))
      || !Array.isArray(adapter.resources) || adapter.resources.length === 0 || !unique(adapter.resources)
      || adapter.resources.some((resource) => !integrationResources.includes(resource))
      || !Array.isArray(adapter.webhookResources) || !unique(adapter.webhookResources)
      || adapter.webhookResources.some((resource) => !integrationResources.includes(resource) || !adapter.resources.includes(resource))
      || !Array.isArray(adapter.extensionFields) || !unique(adapter.extensionFields)
      || adapter.extensionFields.some((field) => typeof field !== "string" || !extensionFieldPattern.test(field))
      || (adapter.markets !== "*" && (!Array.isArray(adapter.markets) || adapter.markets.length === 0
        || !unique(adapter.markets) || adapter.markets.some((market) => typeof market !== "string" || !marketPattern.test(market))))) {
      throw new AdapterRegistryError("invalid_adapter");
    }
    this.byProvider.set(adapter.providerId, adapter);
  }

  get(providerId: string): PlatformAdapter | null {
    return this.byProvider.get(providerId) ?? null;
  }

  supports(providerId: string, resource: IntegrationResource, market: string) {
    const adapter = this.get(providerId);
    return !!adapter && adapter.resources.includes(resource) && (adapter.markets === "*" || adapter.markets.includes(market));
  }

  get size() { return this.byProvider.size; }
}
