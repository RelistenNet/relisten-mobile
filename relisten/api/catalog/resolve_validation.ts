import type { CatalogReferenceRequest, CatalogResolveResponse } from './resolve';

/** Throws unless the reply answers exactly the requested references, in order. */
export function validateResolverResponse(
  request: CatalogReferenceRequest[],
  response: CatalogResolveResponse
) {
  if (response.references.length !== request.length) {
    throw new Error('Catalog resolver omitted requested references.');
  }

  for (let index = 0; index < request.length; index++) {
    const expected = request[index];
    const actual = response.references[index];
    if (
      actual.scheme !== expected.scheme ||
      actual.id !== expected.id ||
      actual.kind !== expected.kind
    ) {
      throw new Error('Catalog resolver returned an unexpected reference.');
    }

    if (actual.availability === 'available' || actual.availability === 'redirected') {
      if (actual.target?.kind !== actual.kind || typeof actual.target.id !== 'string') {
        throw new Error('Catalog resolver returned an invalid target.');
      }
    } else if (actual.availability !== 'unavailable' && actual.availability !== 'retired') {
      throw new Error('Catalog resolver returned an unknown availability.');
    }
  }
}
