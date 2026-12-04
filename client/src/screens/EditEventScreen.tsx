import { useEffect, useMemo, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { SafeAreaView } from "react-native-safe-area-context";
import { BottomSheet, CaptureButton, CaptureInput, DateField, DictateButton, OptionRow, popupAlert } from "../components/capture";
import { fetchEventTypes, updateEvent, updateEventPhoto } from "../services/api";
import type { City, CostCenter, EventItem, EventType } from "../types/app";
import { useCaptureTheme, type CaptureColors } from "../theme/useCaptureTheme";

type Props = {
  token: string;
  event: EventItem;
  cities: City[];
  costCenters: CostCenter[];
  /** Called with the saved event once the server has accepted the changes. */
  onSaved: (event: EventItem) => void;
};


type SelectOption = { id: string; label: string };

/** Labelled dropdown: the field name sits above the current value, and the full option names show in the sheet. */
function SelectField({ label, emptyLabel, options, valueId, onChange }: { label: string; emptyLabel: string; options: SelectOption[]; valueId: string; onChange: (id: string) => void }) {
  const { c, type, layout } = useCaptureTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.id === valueId)?.label;
  return (
    <View style={{ gap: 6 }}>
      <Text style={[type.labelMd, { color: c.onSurfaceVariant }]}>{label}</Text>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current ?? emptyLabel}`}
        style={[{ minHeight: layout.control.inputHeight, borderRadius: layout.radius.default, borderColor: "#D0D5DD", backgroundColor: c.surfaceCard }, selectStyles.box]}
      >
        <Text style={[type.bodyMd, selectStyles.value, { color: current ? c.onSurface : c.onSurfaceVariant }]} numberOfLines={2}>
          {current ?? emptyLabel}
        </Text>
        <MaterialCommunityIcons name="chevron-down" size={20} color={c.onSurfaceVariant} />
      </Pressable>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={label}>
        <View style={selectStyles.list}>
          <OptionRow icon={valueId ? "close-circle-outline" : "check-circle"} label={emptyLabel} onPress={() => { onChange(""); setOpen(false); }} />
          {options.map((option) => (
            <OptionRow key={option.id} icon={option.id === valueId ? "check-circle" : "circle-outline"} label={option.label} onPress={() => { onChange(option.id); setOpen(false); }} />
          ))}
        </View>
      </BottomSheet>
    </View>
  );
}

const selectStyles = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8 },
  value: { flex: 1 },
  list: { gap: 8, paddingBottom: 8 },
});

function toCount(value: string): number | null {
  const digits = value.replace(/[^0-9]/g, "");
  return digits ? Number(digits) : null;
}

/** Edit form for an event: the usual details, plus the ones Google Calendar doesn't have. */
export function EditEventScreen({ token, event, cities, costCenters, onSaved }: Props) {
  const { c, type } = useCaptureTheme();
  const styles = useMemo(() => getStyles(c), [c]);
  const [eventTypes, setEventTypes] = useState<EventType[]>([]);
  const [saving, setSaving] = useState(false);
  /** Photo picked in this form; uploaded when the form is saved. */
  const [newPhoto, setNewPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [title, setTitle] = useState(event.title);
  const [caption, setCaption] = useState(event.caption);
  const [location, setLocation] = useState(event.location);
  const [eventDate, setEventDate] = useState(event.eventDate);
  const [endDate, setEndDate] = useState(event.endDate ?? "");
  const [typeId, setTypeId] = useState(event.typeId ?? "");
  const [cityId, setCityId] = useState(event.cityId ?? "");
  const [costCenterId, setCostCenterId] = useState(event.costCenterId ?? "");
  const [donorName, setDonorName] = useState(event.donorName ?? "");
  const [partners, setPartners] = useState(event.partners ?? "");
  const [beneficiaries, setBeneficiaries] = useState(event.beneficiaryCount != null ? String(event.beneficiaryCount) : "");
  const [volunteers, setVolunteers] = useState(event.volunteerCount != null ? String(event.volunteerCount) : "");
  const [objectives, setObjectives] = useState(event.objectives ?? "");
  const [notes, setNotes] = useState(event.notes ?? "");

  useEffect(() => {
    fetchEventTypes(token).then(setEventTypes).catch(() => undefined);
  }, [token]);

  const centerOptions = useMemo(
    () =>
      costCenters
        .filter((center) => !cityId || !center.cityId || center.cityId === cityId)
        .map((center) => ({ id: center.id, label: `${center.name} (${center.code})` })),
    [costCenters, cityId]
  );

  /** A cost center from another city can't stay selected once the city changes. */
  function handleCityChange(next: string) {
    setCityId(next);
    const center = costCenters.find((item) => item.id === costCenterId);
    if (next && center?.cityId && center.cityId !== next) setCostCenterId("");
  }

  async function pickPhoto(source: "gallery" | "camera") {
    if (source === "camera") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        popupAlert("Permission needed", "Camera permission is required.");
        return;
      }
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8, allowsEditing: false };
    const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (!result.canceled && result.assets[0]) setNewPhoto(result.assets[0]);
  }

  async function handleSave() {
    if (!title.trim() || !caption.trim()) {
      popupAlert("Missing details", "An event needs a title and a description.");
      return;
    }
    try {
      setSaving(true);
      const saved = await updateEvent(token, event.id, {
        title,
        caption,
        location,
        eventDate,
        endDate: endDate || null,
        typeId: typeId || null,
        cityId: cityId || null,
        costCenterId: costCenterId || null,
        donorName,
        partners,
        beneficiaryCount: toCount(beneficiaries),
        volunteerCount: toCount(volunteers),
        objectives,
        notes,
      });
      let final = saved;
      if (newPhoto) final = await updateEventPhoto(token, event.id, newPhoto);
      onSaved(final);
    } catch (error) {
      popupAlert("Could not save the event", (error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
        {event.googleEventId ? (
          <Text style={[type.bodySm, { color: c.onSurfaceVariant }]}>Imported from Google Calendar. Changes here don't change the calendar entry.</Text>
        ) : null}

        <Text style={[type.headlineSm, { color: c.onSurface }]}>Photo</Text>
        {newPhoto || event.mediaUrl ? (
          <Image source={{ uri: newPhoto?.uri ?? event.mediaUrl }} style={styles.photo} resizeMode="cover" />
        ) : (
          <View style={[styles.photo, styles.photoEmpty, { backgroundColor: c.surfaceContainerLow }]}>
            <Text style={[type.bodySm, { color: c.onSurfaceVariant }]}>No photo yet</Text>
          </View>
        )}
        <View style={styles.row}>
          <View style={styles.grow}>
            <CaptureButton label="Choose photo" variant="secondary" icon="image-multiple-outline" onPress={() => void pickPhoto("gallery")} />
          </View>
          <View style={styles.grow}>
            <CaptureButton label="Take photo" variant="secondary" icon="camera-outline" onPress={() => void pickPhoto("camera")} />
          </View>
        </View>
        {newPhoto ? <Text style={[type.bodySm, { color: c.onSurfaceVariant }]}>New photo is uploaded when you save.</Text> : null}

        <Text style={[type.headlineSm, styles.heading, { color: c.onSurface }]}>Basics</Text>
        <CaptureInput label="Event title" value={title} onChangeText={setTitle} />
        <View style={styles.field}>
          <View style={styles.labelRow}>
            <Text style={[type.labelMd, { color: c.onSurfaceVariant }]}>Description</Text>
            <DictateButton value={caption} onChangeText={setCaption} maxLength={500} />
          </View>
          <CaptureInput multiline value={caption} onChangeText={setCaption} maxLength={500} />
        </View>
        <View style={styles.row}>
          <View style={styles.grow}>
            <DateField
              label="Start date"
              value={eventDate}
              onChange={(next) => {
                setEventDate(next);
                if (endDate && endDate < next) setEndDate("");
              }}
            />
          </View>
          <View style={styles.grow}>
            <DateField label="End date (optional)" value={endDate} onChange={setEndDate} placeholder="Same day" minDate={eventDate || undefined} clearable />
          </View>
        </View>
        <CaptureInput label="Location" value={location} onChangeText={setLocation} placeholder="Venue or centre" />

        <Text style={[type.headlineSm, styles.heading, { color: c.onSurface }]}>Where it belongs</Text>
        <SelectField label="Event type" emptyLabel="No type" options={eventTypes.map((t) => ({ id: t.id, label: t.name }))} valueId={typeId} onChange={setTypeId} />
        <SelectField label="City" emptyLabel="No city" options={cities.map((city) => ({ id: city.id, label: city.name }))} valueId={cityId} onChange={handleCityChange} />
        <SelectField label="Cost center" emptyLabel="No cost center" options={centerOptions} valueId={costCenterId} onChange={setCostCenterId} />

        <Text style={[type.headlineSm, styles.heading, { color: c.onSurface }]}>Extra details</Text>
        <CaptureInput label="Donor / funder" value={donorName} onChangeText={setDonorName} placeholder="Who supports this event" />
        <CaptureInput label="Partners" value={partners} onChangeText={setPartners} placeholder="Partner organisations, comma separated" />
        <View style={styles.row}>
          <View style={styles.grow}>
            <CaptureInput label="Students reached" value={beneficiaries} onChangeText={setBeneficiaries} keyboardType="number-pad" placeholder="0" />
          </View>
          <View style={styles.grow}>
            <CaptureInput label="Volunteers" value={volunteers} onChangeText={setVolunteers} keyboardType="number-pad" placeholder="0" />
          </View>
        </View>
        <View style={styles.field}>
          <View style={styles.labelRow}>
            <Text style={[type.labelMd, { color: c.onSurfaceVariant }]}>Objectives</Text>
            <DictateButton value={objectives} onChangeText={setObjectives} />
          </View>
          <CaptureInput multiline value={objectives} onChangeText={setObjectives} placeholder="What the event set out to do" />
        </View>
        <View style={styles.field}>
          <View style={styles.labelRow}>
            <Text style={[type.labelMd, { color: c.onSurfaceVariant }]}>Internal notes</Text>
            <DictateButton value={notes} onChangeText={setNotes} />
          </View>
          <CaptureInput multiline value={notes} onChangeText={setNotes} placeholder="Only visible to people who can edit events" />
        </View>

        <CaptureButton label={saving ? "Saving..." : "Save changes"} icon="content-save-outline" onPress={() => void handleSave()} loading={saving} />
      </ScrollView>
    </SafeAreaView>
  );
}

function getStyles(c: CaptureColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.surface },
    content: { padding: 16, gap: 14, paddingBottom: 40 },
    row: { flexDirection: "row", gap: 10 },
    grow: { flex: 1 },
    field: { gap: 6 },
    labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    heading: { marginTop: 8 },
    photo: { width: "100%", aspectRatio: 16 / 9, borderRadius: 12 },
    photoEmpty: { alignItems: "center", justifyContent: "center" },
  });
}
