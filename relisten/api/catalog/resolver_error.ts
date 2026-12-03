/** The resolver request failed. `status` is the HTTP status when there was a response. */
export class CatalogResolverRequestError extends Error {
  constructor(
    readonly status: number | undefined,
    options?: { cause?: unknown }
  ) {
    super(
      status
        ? `Catalog resolver request failed with ${status}.`
        : 'Catalog resolver request failed.',
      options
    );
    this.name = 'CatalogResolverRequestError';
  }
}
