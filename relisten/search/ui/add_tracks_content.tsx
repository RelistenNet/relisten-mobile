import { ListLoadingIndicator, ListLayout } from '@/relisten/components/list_loading_indicator';
import { LoadNotice, useRefreshContext } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';

export function AddTracksContent({
  layout,
  hasRows,
  empty,
  children,
}: React.PropsWithChildren<{ layout: ListLayout; hasRows: boolean; empty: string }>) {
  const { loading, failed, offline, showCached } = useRefreshContext();
  if (loading)
    return <ListLoadingIndicator layout={layout} onShowCached={hasRows ? showCached : undefined} />;
  if (!hasRows)
    return failed || offline ? (
      <LoadNotice />
    ) : (
      <RelistenText className="p-6 text-center">{empty}</RelistenText>
    );
  return (
    <>
      {failed && <LoadNotice hasRows />}
      {children}
    </>
  );
}
