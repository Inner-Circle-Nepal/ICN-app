import React, { useState } from "react";
import { Linking, Pressable, Text, TextInput, View } from "react-native";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTheme } from "@/hooks/useTheme";
import { site } from "@/constants/site";
import { SettingsFrame } from "@/features/settings/SettingsFrame";
import { settingsStyles as styles } from "@/features/settings/styles";

const tipFormSchema = z.object({
  desk: z.enum(["tips", "corrections", "editor"]),
  email: z
    .string()
    .trim()
    .email("Please enter a valid return email address")
    .or(z.literal("")),
  subject: z
    .string()
    .trim()
    .min(4, "Subject must be at least 4 characters")
    .max(120, "Subject must be under 120 characters"),
  message: z
    .string()
    .trim()
    .min(15, "Please include at least 15 characters of detail"),
});

type TipFormValues = z.infer<typeof tipFormSchema>;

/** Settings → Contact the newsroom: tips, corrections and letters, by email. */
export default function ContactSettingsScreen() {
  const { palette } = useTheme();
  const [tipSubmitted, setTipSubmitted] = useState(false);
  const [tipError, setTipError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TipFormValues>({
    resolver: zodResolver(tipFormSchema),
    defaultValues: {
      desk: "tips",
      email: "",
      subject: "",
      message: "",
    },
  });

  const onSubmitTip = async (values: TipFormValues) => {
    const targetEmail =
      values.desk === "tips"
        ? site.tipsEmail
        : values.desk === "corrections"
          ? site.correctionsEmail
          : site.contactEmail;

    const bodyLines = [
      values.message,
      "",
      "---",
      values.email ? `Reply-To: ${values.email}` : "Sent via Inner Circle Nepal mobile app",
    ];
    const mailtoUrl = `mailto:${targetEmail}?subject=${encodeURIComponent(
      `[ICN ${values.desk.toUpperCase()}] ${values.subject}`,
    )}&body=${encodeURIComponent(bodyLines.join("\n"))}`;

    try {
      await Linking.openURL(mailtoUrl);
      setTipError(null);
      setTipSubmitted(true);
      reset();
    } catch {
      /*
       * Nothing was sent. This used to report success anyway, which on a
       * device with no mail account configured meant a reader watched their
       * tip vanish and believed the newsroom had it. Give them the address
       * instead so they can still reach the desk.
       */
      setTipSubmitted(false);
      setTipError(
        `We couldn’t open your mail app. Please write to ${targetEmail} directly.`,
      );
    }
  };

  return (
    <SettingsFrame title="Contact the newsroom">
      <View
        style={[
          styles.formCard,
          {
            borderColor: palette.ink,
            backgroundColor: palette.paper2,
          },
        ]}
      >
        <Text style={[styles.kicker, { color: palette.ink }]}>
          Confidential tips · Corrections · Letters
        </Text>
        <Text style={[styles.formHeadline, { color: palette.ink }]}>
          Write to the Desk
        </Text>
        <Text style={[styles.settingDesc, { color: palette.quiet }]}>
          Send a story lead, request a factual correction, or reach the
          editors in Kathmandu.
        </Text>

        {/* Desk selector */}
        <Controller
          control={control}
          name="desk"
          render={({ field: { value, onChange } }) => (
            <View style={styles.segmentedRow}>
              {(
                [
                  { key: "tips", label: "News Tip" },
                  { key: "corrections", label: "Correction" },
                  { key: "editor", label: "Editorial" },
                ] as const
              ).map((item) => {
                const active = value === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => onChange(item.key)}
                    style={[
                      styles.segmentBtn,
                      {
                        borderColor: active ? palette.ink : palette.rule2,
                        backgroundColor: active
                          ? palette.ink
                          : "transparent",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        { color: active ? palette.paper : palette.ink },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        />

        {/* Subject */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.fieldLabel, { color: palette.quiet }]}>
            Subject
          </Text>
          <Controller
            control={control}
            name="subject"
            render={({ field: { value, onChange, onBlur } }) => (
              <TextInput
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder="Brief summary of your tip or note"
                placeholderTextColor={palette.quiet}
                style={[
                  styles.textInput,
                  {
                    color: palette.ink,
                    borderColor: errors.subject
                      ? palette.red
                      : palette.rule2,
                    backgroundColor: palette.paper,
                  },
                ]}
              />
            )}
          />
          {errors.subject ? (
            <Text style={[styles.errorText, { color: palette.red }]}>
              {errors.subject.message}
            </Text>
          ) : null}
        </View>

        {/* Return email (optional) */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.fieldLabel, { color: palette.quiet }]}>
            Your email (optional, for reporter follow-up)
          </Text>
          <Controller
            control={control}
            name="email"
            render={({ field: { value, onChange, onBlur } }) => (
              <TextInput
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="you@example.com"
                placeholderTextColor={palette.quiet}
                style={[
                  styles.textInput,
                  {
                    color: palette.ink,
                    borderColor: errors.email
                      ? palette.red
                      : palette.rule2,
                    backgroundColor: palette.paper,
                  },
                ]}
              />
            )}
          />
          {errors.email ? (
            <Text style={[styles.errorText, { color: palette.red }]}>
              {errors.email.message}
            </Text>
          ) : null}
        </View>

        {/* Message */}
        <View style={styles.fieldGroup}>
          <Text style={[styles.fieldLabel, { color: palette.quiet }]}>
            Message or dispatch details
          </Text>
          <Controller
            control={control}
            name="message"
            render={({ field: { value, onChange, onBlur } }) => (
              <TextInput
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                multiline
                numberOfLines={4}
                placeholder="Include relevant dates, documents, or article headline…"
                placeholderTextColor={palette.quiet}
                style={[
                  styles.textArea,
                  {
                    color: palette.ink,
                    borderColor: errors.message
                      ? palette.red
                      : palette.rule2,
                    backgroundColor: palette.paper,
                  },
                ]}
              />
            )}
          />
          {errors.message ? (
            <Text style={[styles.errorText, { color: palette.red }]}>
              {errors.message.message}
            </Text>
          ) : null}
        </View>

        <Pressable
          onPress={() => void handleSubmit((vals) => void onSubmitTip(vals))()}
          style={[
            styles.submitBtn,
            {
              backgroundColor: palette.ink,
              borderColor: palette.ink,
            },
          ]}
        >
          <Text style={[styles.submitBtnText, { color: palette.paper }]}>
            Compose Dispatch to Desk
          </Text>
        </Pressable>

        {tipSubmitted ? (
          <Text
            style={[styles.notifFeedback, { color: palette.ink }]}
            accessibilityLiveRegion="polite"
          >
            Opened in your mail client. Thank you for writing to the desk.
          </Text>
        ) : null}

        {tipError ? (
          <Text
            style={[styles.notifFeedback, { color: palette.red }]}
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
          >
            {tipError}
          </Text>
        ) : null}
      </View>
    </SettingsFrame>
  );
}
