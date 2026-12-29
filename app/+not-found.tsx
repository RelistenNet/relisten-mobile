import {
  Redirect,
  Unmatched,
  useUnstableGlobalHref,
  usePathname,
  useRootNavigationState,
} from 'expo-router';
import { log } from '@/relisten/util/logging';

const logger = log.extend('not-found');

export default function Page() {
  const pathname = usePathname();
  const href = useUnstableGlobalHref();
  const rootNavigationState = useRootNavigationState();

  if (!rootNavigationState?.key) return null;

  const [, artistSlug] = pathname.split('/');

  if (artistSlug && artistSlug !== 'relisten' && artistSlug !== 'web') {
    // deep link from web
    logger.info(`redirecting to /web${pathname}`);
    return <Redirect href={`/web${href}`} />;
  }

  logger.error(`Totally unknown route: ${pathname}`);

  return <Unmatched />;
}
