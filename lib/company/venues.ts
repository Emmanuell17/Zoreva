import { defaultShiftTemplates } from "@/lib/company/defaults";

type VenueShift = { name: string; startTime: string; endTime: string; slots: number };

export type Venue = {
  id: string;
  name: string;
  /** The people who usually work there, so managers recognise their own team. */
  staff: string;
  /** A starting point the manager can change. Two shifts in one venue never share the same times. */
  shifts: VenueShift[];
};

const shift = (name: string, startTime: string, endTime: string, slots: number): VenueShift => ({
  name,
  startTime,
  endTime,
  slots,
});

/** Each venue has a photo at /venues/<id>.webp. */
export const VENUES: Venue[] = [
  {
    id: "restaurant",
    name: "Restaurant",
    staff: "Chefs, servers, hosts, kitchen assistants",
    shifts: [
      shift("Kitchen prep", "09:00", "15:00", 2),
      shift("Lunch", "11:00", "16:00", 4),
      shift("Dinner", "17:00", "23:00", 5),
    ],
  },
  {
    id: "cafe",
    name: "Café or coffee shop",
    staff: "Baristas, cashiers, supervisors",
    shifts: [
      shift("Opening", "06:30", "12:30", 2),
      shift("Midday", "10:00", "15:00", 2),
      shift("Closing", "12:30", "18:30", 2),
    ],
  },
  {
    id: "hotel",
    name: "Hotel or guesthouse",
    staff: "Reception, housekeeping, maintenance, restaurant staff",
    shifts: [
      shift("Early reception", "07:00", "15:00", 2),
      shift("Housekeeping", "09:00", "15:00", 4),
      shift("Late reception", "15:00", "23:00", 2),
      shift("Night reception", "23:00", "07:00", 1),
    ],
  },
  {
    id: "bar",
    name: "Bar or pub",
    staff: "Bartenders, servers, door staff, kitchen staff",
    shifts: [
      shift("Day", "11:00", "17:00", 2),
      shift("Evening", "17:00", "23:00", 4),
      shift("Late and close", "20:00", "02:00", 3),
    ],
  },
  {
    id: "fast-food",
    name: "Fast food or takeaway",
    staff: "Counter staff, cooks, delivery drivers",
    shifts: [
      shift("Lunch", "10:00", "16:00", 4),
      shift("Dinner", "16:00", "22:00", 5),
      shift("Late", "18:00", "00:00", 3),
    ],
  },
  {
    id: "bakery",
    name: "Bakery or patisserie",
    staff: "Bakers, pastry chefs, shop assistants",
    shifts: [
      shift("Baking", "03:00", "10:00", 2),
      shift("Morning shop", "06:30", "12:30", 2),
      shift("Afternoon shop", "12:30", "18:00", 2),
    ],
  },
  {
    id: "catering",
    name: "Catering and events",
    staff: "Event chefs, waiting staff, setup crew",
    shifts: [
      shift("Kitchen prep", "08:00", "14:00", 3),
      shift("Setup", "14:00", "18:00", 4),
      shift("Event service", "17:00", "23:00", 6),
      shift("Pack down", "22:00", "01:00", 3),
    ],
  },
  {
    id: "canteen",
    name: "Canteen",
    staff: "Cooks, serving staff, dishwashers",
    shifts: [
      shift("Breakfast", "06:00", "11:00", 3),
      shift("Lunch", "10:00", "15:00", 5),
      shift("Clean down", "14:00", "17:00", 2),
    ],
  },
  {
    id: "food-truck",
    name: "Food truck or stall",
    staff: "Cooks, servers, drivers",
    shifts: [shift("Lunch", "10:00", "15:00", 2), shift("Evening", "16:00", "22:00", 2)],
  },
];

export const OTHER_VENUE: Venue = {
  id: "other",
  name: "Something else",
  staff: "Any other food or hospitality team",
  shifts: defaultShiftTemplates.slice(0, 2).map((item) => ({ ...item })),
};

export function venueById(id: string): Venue | undefined {
  return [...VENUES, OTHER_VENUE].find((venue) => venue.id === id);
}
