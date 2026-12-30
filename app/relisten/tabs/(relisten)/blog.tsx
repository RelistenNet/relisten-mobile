import { MaterialIcons } from '@expo/vector-icons';
import dayjs from 'dayjs';
import { openRelistenWeb } from '@/relisten/util/open_relisten_web';
import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { ListLoadingIndicator } from '@/relisten/components/list_loading_indicator';
import { NonIdealState } from '@/relisten/components/non_ideal_state';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SectionedListItem } from '@/relisten/components/sectioned_list_item';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';

interface BlogPost {
  title: string;
  description?: string | null;
  subtitle?: string;
  date: string;
  url: string;
  authors: { name: string }[];
}

async function loadPosts(signal: AbortSignal): Promise<BlogPost[]> {
  const response = await fetch('https://relisten.net/api/blog/posts', { signal });
  if (!response.ok) throw new Error(`Blog request failed (${response.status})`);
  const { posts } = await response.json();
  if (!Array.isArray(posts) || !posts.every(isBlogPost)) throw new Error('Invalid blog feed');
  return posts;
}

function isBlogPost(post: Partial<BlogPost> | null): post is BlogPost {
  return (
    typeof post?.title === 'string' &&
    typeof post.date === 'string' &&
    typeof post.url === 'string' &&
    post.url.startsWith('https://relisten.net/blog/') &&
    (post.description == null || typeof post.description === 'string') &&
    (post.subtitle == null || typeof post.subtitle === 'string') &&
    Array.isArray(post.authors) &&
    post.authors.every((author) => typeof author?.name === 'string')
  );
}

function PostRow({ post }: { post: BlogPost }) {
  return (
    <SectionedListItem
      accessibilityRole="link"
      cn="flex-row items-center gap-4 py-4"
      onPress={() => openRelistenWeb(post.url)}
    >
      <View className="flex-1 gap-1">
        <RelistenText className="text-sm text-relisten-blue-300">
          {dayjs(post.date).format('MMM D, YYYY')}
        </RelistenText>
        <RelistenText className="text-lg font-bold">{post.title}</RelistenText>
        <RelistenText className="text-gray-300">{post.description || post.subtitle}</RelistenText>
        <RelistenText className="text-sm text-gray-400">
          {post.authors.map((author) => author.name).join(', ')}
        </RelistenText>
      </View>
      <MaterialIcons name="open-in-new" color="#9ca3af" size={18} />
    </SectionedListItem>
  );
}

export default function BlogPage() {
  const scrollProps = usePlayerBottomScrollViewProps({});
  const online = useShouldMakeNetworkRequests();
  const [attempt, setAttempt] = useState(0);
  const [posts, setPosts] = useState<BlogPost[] | null>();
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    const { signal } = controller;
    setPosts(undefined);
    void loadPosts(signal).then(
      (items) => {
        if (!signal.aborted) setPosts(items);
      },
      () => {
        if (!signal.aborted) setPosts(null);
      }
    );
    return () => controller.abort();
  }, [online, attempt]);

  if (!online) {
    return (
      <NonIdealState
        icon="cloud-off"
        title="Offline"
        description="Connect to the internet to read the blog."
      />
    );
  }
  if (posts === null) {
    return (
      <NonIdealState
        title="Blog unavailable"
        description="Could not load the latest posts."
        actionText="Try again"
        onAction={() => setAttempt((value) => value + 1)}
      />
    );
  }
  return (
    <FlatList
      {...scrollProps}
      data={posts ?? []}
      keyExtractor={(post) => post.url}
      ItemSeparatorComponent={ItemSeparator}
      ListEmptyComponent={
        posts === undefined ? (
          <ListLoadingIndicator rows={3} />
        ) : (
          <NonIdealState icon="article" title="No posts yet" description="Check back later." />
        )
      }
      renderItem={({ item }) => <PostRow post={item} />}
    />
  );
}
