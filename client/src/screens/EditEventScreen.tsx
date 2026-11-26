import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CaptureButton, CaptureInput, DateField, DictateButton, FilterSelect, popupAlert } from "../components/capture";
import { fetchEventTypes, updateEvent } from "../services/api";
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
      onSaved(saved);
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

        <Text style={[type.headlineSm, { color: c.onSurface }]}>Basics</Text>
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
        <View style={styles.selects}>
          <FilterSelect label="Event type" allLabel="No type" options={eventTypes.map((t) => ({ id: t.id, label: t.name }))} valueId={typeId} onChange={setTypeId} />
          <FilterSelect label="City" allLabel="No city" options={cities.map((city) => ({ id: city.id, label: city.name }))} valueId={cityId} onChange={setCityId} />
          <FilterSelect label="Cost center" allLabel="No cost center" options={centerOptions} valueId={costCenterId} onChange={setCostCenterId} />
        </View>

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
    selects: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  });
}
