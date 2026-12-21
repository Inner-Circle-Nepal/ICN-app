import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import { useAuth } from "@clerk/expo";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import Svg, { Path, Rect, Circle } from "react-native-svg";

import { isClerkConfigured } from "@/constants/config";
import { useTheme } from "@/hooks/useTheme";
import { fontFamilies, spacing } from "@/theme/tokens";
import { Avatar } from "@/components/chautari/Avatar";
import { ConfirmSheet, type ConfirmRequest } from "@/components/ConfirmSheet";
import { EmptyState } from "@/components/EmptyState";
import { ErrorMessage } from "@/components/ErrorMessage";
import { useToast } from "@/components/Toast";
import { getArticleBySlug } from "@/lib/api/queries";
import { ReaderApiError } from "@/lib/api/readerProfile";
import { uploadPostPhoto } from "@/lib/api/posts";
import { useMyProfile } from "@/features/profile/useMyProfile";
import { profileImageDataUri } from "@/features/profile/photo";
import { useCreatePost } from "@/features/posts/usePosts";
import {
  POST_MAX_PHOTOS,
  charsLeft,
  cleanPostBody,
  storyLinkIn,
  withoutLink,
} from "@/features/posts/text";
import { imageSource, sizedImageUrl } from "@/utils/images";

/**
 * Writing a post (the + on the Following tab; decided 2026-12-04, in v1
 * since 2026-12-21). Words up to 500 characters with up to 4 photos, or one
 * of our stories with a comment: pasting an icn.news story link turns it
 * into the story's card (`?story=<slug>` opens with one attached). Photos
 * upload as they're picked, so Post is quick. The post goes to your
 * profile and your followers' feeds. The server decides; its refusals are
 * shown as they come (`docs/contracts/posts.md`).
 */
export default function NewPostScreen() {
  const { palette } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: palette.paper }]}>
      {isClerkConfigured ? (
        <Composer />
      ) : (
        <EmptyState kicker="Posts" title="Posting isn't available" description="This version of the app has no accounts." />
      )}
    </View>
  );
}

interface DraftPhoto {
  key: string;
  localUri: string;
  dataUri: string;
  status: "uploading" | "done" | "failed";
  path?: string;
  error?: string;
}

let nextKey = 1;

function Composer() {
  const router = useRouter();
  const { palette } = useTheme();
  const toast = useToast();
  const { getToken } = useAuth();
  const { profile, isSignedIn } = useMyProfile();
  const params = useLocalSearchParams<{ story?: string }>();
  const create = useCreatePost(profile?.username);

  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [detached, setDetached] = useState<string | null>(null);
  const [presetStory, setPresetStory] = useState<string | null>(() =>
    typeof params.story === "string" && params.story ? params.story : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  // A story: opened with one, or a link pasted in the words (unless detached).
  const link = useMemo(() => {
    const found = storyLinkIn(text);
    return found && found.url !== detached ? found : null;
  }, [text, detached]);
  const storySlug = photos.length === 0 ? (presetStory ?? link?.slug ?? null) : null;
  const story = useQuery({
    queryKey: ["article", storySlug ?? ""],
    queryFn: () => getArticleBySlug(storySlug ?? ""),
    enabled: !!storySlug,
    staleTime: 5 * 60 * 1000,
  });
  const article = storySlug ? (story.data ?? null) : null;

  const body = article && link && !presetStory ? withoutLink(text, link.url) : cleanPostBody(text);
  const left = charsLeft(body);
  const uploading = photos.some((p) => p.status === "uploading");
  const failed = photos.some((p) => p.status === "failed");
  const hasContent = text.trim().length > 0 || photos.length > 0 || !!presetStory;
  const canPost =
    !create.isPending &&
    !uploading &&
    !failed &&
    left >= 0 &&
    (body.length > 0 || photos.length > 0 || !!article) &&
    !(storySlug && story.isFetching);

  // Leaving with something written asks first (Cancel, back, swipe).
  const [leaving, setLeaving] = useState(false);
  const allowLeaving = usePreventRemove(hasContent && !leaving, ({ repeat }) =>
    setConfirm({
      title: "Discard this post?",
      message: "What you've written and the photos you've added will be lost.",
      confirmLabel: "Discard",
      cancelLabel: "Keep writing",
      destructive: true,
      onConfirm: () => {
        setLeaving(true);
        repeat();
      },
    }),
  );

  const close = () => (router.canGoBack() ? router.back() : router.replace("/following"));

  const upload = async (key: string, dataUri: string) => {
    try {
      const done = await uploadPostPhoto(getToken, dataUri);
      setPhotos((list) => list.map((p) => (p.key === key ? { ...p, status: "done", path: done.path } : p)));
    } catch (e) {
      const message = e instanceof ReaderApiError ? e.message : "That photo didn't upload.";
      setPhotos((list) => list.map((p) => (p.key === key ? { ...p, status: "failed", error: message } : p)));
    }
  };

  const pick = async () => {
    setError(null);
    const room = POST_MAX_PHOTOS - photos.length;
    if (room <= 0) return;
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: room,
      quality: 0.7,
      base64: true,
    });
    if (picked.canceled) return;
    const added: DraftPhoto[] = [];
    for (const asset of (picked.assets ?? []).slice(0, room)) {
      const dataUri = profileImageDataUri(asset);
      if (!dataUri) continue;
      added.push({ key: `p${nextKey++}`, localUri: asset.uri, dataUri, status: "uploading" });
    }
    if (added.length === 0) {
      setError("Those photos couldn't be read. Please try others.");
      return;
    }
    setPhotos((list) => [...list, ...added]);
    // One after another: the server resizes them, and refuses when too busy.
    for (const p of added) await upload(p.key, p.dataUri);
  };

  const retry = (p: DraftPhoto) => {
    setPhotos((list) => list.map((x) => (x.key === p.key ? { ...x, status: "uploading", error: undefined } : x)));
    void upload(p.key, p.dataUri);
  };

  const submit = async () => {
    setError(null);
    try {
      await create.mutateAsync({
        body: body || undefined,
        photos: photos.map((p) => p.path).filter((p): p is string => !!p),
        articleId: article?.id,
      });
      setLeaving(true);
      allowLeaving();
      toast.show({ icon: "check", message: "Posted. It's on your profile and your followers' feeds." });
      close();
    } catch (e) {
      setError(e instanceof ReaderApiError ? e.message : "Your post wasn't sent. Check your connection and try again.");
    }
  };

  if (!isSignedIn || !profile) {
    return (
      <>
        <TopBar onCancel={close} onPost={() => {}} canPost={false} busy={false} />
        <EmptyState
          kicker="Posts"
          title="Sign in to post"
          description="Posts go to your profile and to the people who follow you."
          actionLabel="Sign in"
          onAction={() => router.push("/sign-in")}
        />
      </>
    );
  }

  return (
    <>
      <TopBar onCancel={close} onPost={() => void submit()} canPost={canPost} busy={create.isPending} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.authorRow}>
          <Avatar name={profile.display_name} imageUrl={profile.avatar_url} size="md" />
          <View>
            <Text style={[styles.name, { color: palette.ink }]}>{profile.display_name}</Text>
            <Text style={[styles.meta, { color: palette.quiet }]}>To your followers and your profile</Text>
          </View>
        </View>

        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={article ? "Add a comment (optional)" : "What do you want to share?"}
          placeholderTextColor={palette.quiet}
          multiline
          autoFocus
          maxLength={2000}
          textAlignVertical="top"
          style={[styles.input, { color: palette.ink }]}
          accessibilityLabel="Post text"
        />

        {photos.length > 0 ? (
          <View style={styles.photos}>
            {photos.map((p) => (
              <View key={p.key} style={[styles.thumb, { backgroundColor: palette.paper2 }]}>
                <Image source={{ uri: p.localUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                {p.status === "uploading" ? (
                  <View style={styles.thumbVeil}>
                    <ActivityIndicator color="#fff" />
                  </View>
                ) : p.status === "failed" ? (
                  <Pressable
                    onPress={() => retry(p)}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.error ?? "Upload failed"}. Try again`}
                    style={styles.thumbVeil}
                  >
                    <Text style={styles.thumbRetry}>Try again</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => setPhotos((list) => list.filter((x) => x.key !== p.key))}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Remove photo"
                  style={styles.thumbX}
                >
                  <Svg width={12} height={12} viewBox="0 0 24 24" fill="none">
                    <Path d="M6 6l12 12M18 6L6 18" stroke="#fff" strokeWidth={3} strokeLinecap="round" />
                  </Svg>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        {storySlug ? (
          <View style={[styles.story, { borderColor: palette.rule }]}>
            {story.isFetching && !article ? (
              <ActivityIndicator style={styles.storyLoading} color={palette.quiet} />
            ) : article ? (
              <>
                {article.hero_image ? (
                  <Image
                    source={imageSource(sizedImageUrl(article.hero_image, 828))}
                    style={styles.storyImage}
                    contentFit="cover"
                  />
                ) : null}
                <View style={styles.storyText}>
                  <Text style={[styles.kicker, { color: palette.red }]}>Inner Circle Nepal</Text>
                  <Text style={[styles.storyTitle, { color: palette.ink }]} numberOfLines={3}>
                    {article.title}
                  </Text>
                </View>
              </>
            ) : (
              <Text style={[styles.storyMissing, { color: palette.quiet }]}>
                That story couldn&apos;t be found. The link stays as words.
              </Text>
            )}
            <Pressable
              onPress={() => {
                if (presetStory) setPresetStory(null);
                else if (link) setDetached(link.url);
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Don't attach the story"
              style={[styles.storyX, { backgroundColor: palette.ink }]}
            >
              <Svg width={12} height={12} viewBox="0 0 24 24" fill="none">
                <Path d="M6 6l12 12M18 6L6 18" stroke={palette.paper} strokeWidth={3} strokeLinecap="round" />
              </Svg>
            </Pressable>
          </View>
        ) : null}

        {error ? <ErrorMessage message={error} onDismiss={() => setError(null)} style={styles.error} /> : null}

        <View style={[styles.tools, { borderTopColor: palette.rule }]}>
          <Pressable
            onPress={() => void pick()}
            disabled={photos.length >= POST_MAX_PHOTOS || !!storySlug}
            accessibilityRole="button"
            accessibilityLabel="Add photos"
            accessibilityState={{ disabled: photos.length >= POST_MAX_PHOTOS || !!storySlug }}
            style={({ pressed }) => [
              styles.tool,
              { opacity: photos.length >= POST_MAX_PHOTOS || storySlug ? 0.35 : 1 },
              pressed && styles.pressed,
            ]}
          >
            <PhotoIcon color={palette.ink} />
            <Text style={[styles.toolText, { color: palette.ink }]}>
              {photos.length > 0 ? `Photos ${photos.length}/${POST_MAX_PHOTOS}` : "Photos"}
            </Text>
          </Pressable>
          <Text style={[styles.counter, { color: left < 0 ? palette.red : left <= 50 ? palette.ink : palette.quiet }]}>
            {left}
          </Text>
        </View>
        <Text style={[styles.hint, { color: palette.quiet }]}>
          {storySlug
            ? "A shared story can't have photos as well."
            : "Paste a link to an Inner Circle Nepal story to share it."}
        </Text>
      </ScrollView>
      <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

function TopBar({
  onCancel,
  onPost,
  canPost,
  busy,
}: {
  onCancel: () => void;
  onPost: () => void;
  canPost: boolean;
  busy: boolean;
}) {
  const { palette } = useTheme();
  return (
    <View style={[styles.topBar, { borderBottomColor: palette.rule }]}>
      <Pressable onPress={onCancel} hitSlop={10} accessibilityRole="button" style={styles.cancel}>
        <Text style={[styles.cancelText, { color: palette.ink }]}>Cancel</Text>
      </Pressable>
      <Text style={[styles.topTitle, { color: palette.ink }]}>New post</Text>
      <Pressable
        onPress={onPost}
        disabled={!canPost || busy}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canPost, busy }}
        style={({ pressed }) => [
          styles.postBtn,
          { backgroundColor: palette.ink, opacity: canPost || busy ? 1 : 0.35 },
          pressed && styles.pressed,
        ]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={palette.paper} />
        ) : (
          <Text style={[styles.postText, { color: palette.paper }]}>Post</Text>
        )}
      </Pressable>
    </View>
  );
}

function PhotoIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={4.5} width={18} height={15} rx={2} stroke={color} strokeWidth={1.7} />
      <Circle cx={8.5} cy={9.5} r={1.6} stroke={color} strokeWidth={1.5} />
      <Path d="M3.5 17l5-4.5 3.5 3 3-2.5 5.5 4.5" stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.gutter,
    height: 56,
    borderBottomWidth: 1,
  },
  cancel: { minWidth: 64 },
  cancelText: { fontFamily: fontFamilies.sansRegular, fontSize: 15 },
  topTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 19 },
  postBtn: {
    minWidth: 64,
    height: 34,
    borderRadius: 17,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  postText: { fontFamily: fontFamilies.sansMedium, fontSize: 13, letterSpacing: 0.6 },
  body: { paddingHorizontal: spacing.gutter, paddingTop: 16, paddingBottom: 48 },
  authorRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  name: { fontFamily: fontFamilies.sansMedium, fontSize: 15 },
  meta: { fontFamily: fontFamilies.sansRegular, fontSize: 12, marginTop: 1 },
  input: {
    fontFamily: fontFamilies.sansRegular,
    fontSize: 17,
    lineHeight: 24,
    minHeight: 120,
    marginTop: 12,
    paddingTop: Platform.OS === "ios" ? 4 : 0,
  },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  thumb: { width: 76, height: 76, borderRadius: 8, overflow: "hidden" },
  thumbVeil: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  thumbRetry: { color: "#fff", fontFamily: fontFamilies.sansMedium, fontSize: 11 },
  thumbX: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  story: { marginTop: 8, borderWidth: 1, borderRadius: 10, overflow: "hidden" },
  storyLoading: { padding: 24 },
  storyImage: { width: "100%", aspectRatio: 1.9 },
  storyText: { padding: 12 },
  storyMissing: { padding: 14, fontFamily: fontFamilies.sansRegular, fontSize: 13 },
  kicker: { fontFamily: fontFamilies.sansMedium, fontSize: 10.5, letterSpacing: 1.1, textTransform: "uppercase" },
  storyTitle: { fontFamily: fontFamilies.serifMedium, fontSize: 17, lineHeight: 22, marginTop: 4 },
  storyX: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  error: { marginTop: 14 },
  tools: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 16,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  tool: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  toolText: { fontFamily: fontFamilies.sansMedium, fontSize: 13 },
  counter: { fontFamily: fontFamilies.sansMedium, fontSize: 13, fontVariant: ["tabular-nums"] },
  hint: { fontFamily: fontFamilies.sansRegular, fontSize: 12, marginTop: 6 },
  pressed: { opacity: 0.7 },
});
