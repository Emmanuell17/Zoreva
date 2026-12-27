import { defaultShiftTemplates } from "@/lib/company/defaults";

type VenueShift = {
  name: string;
  area: string;
  startTime: string;
  endTime: string;
  slots: number;
};

export type Venue = {
  id: string;
  name: string;
  /** The people who usually work there, so managers recognise their own team. */
  staff: string;
  /** Suggested areas. Managers can type any other. */
  areas: string[];
  /** A starting point the manager can change. One area never has the same times twice. */
  shifts: VenueShift[];
};

const shift = (
  area: string,
  name: string,
  startTime: string,
  endTime: string,
  slots: number,
): VenueShift => ({ area, name, startTime, endTime, slots });

/** Each venue has a photo at /venues/<id>.webp. */
export const VENUES: Venue[] = [
  {
    id: "restaurant",
    name: "Restaurant",
    staff: "Chefs, servers, hosts, kitchen assistants",
    areas: ["Kitchen", "Floor", "Bar"],
    shifts: [
      shift("Kitchen", "Lunch", "10:00", "16:00", 2),
      shift("Floor", "Lunch", "11:00", "16:00", 3),
      shift("Kitchen", "Dinner", "16:00", "23:00", 3),
      shift("Floor", "Dinner", "17:00", "23:00", 4),
      shift("Bar", "Dinner", "17:00", "23:00", 1),
    ],
  },
  {
    id: "cafe",
    name: "Café or coffee shop",
    staff: "Baristas, cashiers, supervisors",
    areas: ["Counter", "Kitchen", "Floor"],
    shifts: [
      shift("Counter", "Opening", "06:30", "12:30", 2),
      shift("Kitchen", "Opening", "06:30", "12:30", 1),
      shift("Counter", "Closing", "12:30", "18:30", 2),
    ],
  },
  {
    id: "hotel",
    name: "Hotel or guesthouse",
    staff: "Reception, housekeeping, maintenance, restaurant staff",
    areas: ["Reception", "Housekeeping", "Restaurant", "Maintenance"],
    shifts: [
      shift("Reception", "Early", "07:00", "15:00", 2),
      shift("Reception", "Late", "15:00", "23:00", 2),
      shift("Reception", "Night", "23:00", "07:00", 1),
      shift("Housekeeping", "Rooms", "09:00", "15:00", 4),
      shift("Restaurant", "Breakfast", "06:00", "11:00", 2),
    ],
  },
  {
    id: "bar",
    name: "Bar or pub",
    staff: "Bartenders, servers, door staff, kitchen staff",
    areas: ["Bar", "Floor", "Kitchen", "Door"],
    shifts: [
      shift("Bar", "Day", "11:00", "17:00", 1),
      shift("Bar", "Evening", "17:00", "23:00", 2),
      shift("Kitchen", "Evening", "17:00", "23:00", 1),
      shift("Bar", "Late and close", "20:00", "02:00", 2),
      shift("Door", "Late and close", "20:00", "02:00", 1),
    ],
  },
  {
    id: "fast-food",
    name: "Fast food or takeaway",
    staff: "Counter staff, cooks, delivery drivers",
    areas: ["Kitchen", "Counter", "Delivery"],
    shifts: [
      shift("Kitchen", "Lunch", "10:00", "16:00", 2),
      shift("Counter", "Lunch", "10:00", "16:00", 2),
      shift("Kitchen", "Dinner", "16:00", "22:00", 2),
      shift("Counter", "Dinner", "16:00", "22:00", 2),
      shift("Delivery", "Dinner", "17:00", "22:00", 2),
    ],
  },
  {
    id: "bakery",
    name: "Bakery or patisserie",
    staff: "Bakers, pastry chefs, shop assistants",
    areas: ["Bakehouse", "Shop"],
    shifts: [
      shift("Bakehouse", "Baking", "03:00", "10:00", 2),
      shift("Shop", "Morning", "06:30", "12:30", 2),
      shift("Shop", "Afternoon", "12:30", "18:00", 2),
    ],
  },
  {
    id: "catering",
    name: "Catering and events",
    staff: "Event chefs, waiting staff, setup crew",
    areas: ["Kitchen", "Service", "Setup"],
    shifts: [
      shift("Kitchen", "Prep", "08:00", "14:00", 3),
      shift("Setup", "Before the event", "14:00", "18:00", 4),
      shift("Service", "Event", "17:00", "23:00", 6),
      shift("Setup", "Pack down", "22:00", "01:00", 3),
    ],
  },
  {
    id: "canteen",
    name: "Canteen",
    staff: "Cooks, serving staff, dishwashers",
    areas: ["Kitchen", "Serving", "Dishwashing"],
    shifts: [
      shift("Kitchen", "Morning", "06:00", "14:00", 3),
      shift("Serving", "Breakfast", "06:30", "11:00", 2),
      shift("Serving", "Lunch", "11:00", "15:00", 4),
      shift("Dishwashing", "Lunch", "11:00", "16:00", 2),
    ],
  },
  {
    id: "food-truck",
    name: "Food truck or stall",
    staff: "Cooks, servers, drivers",
    areas: ["Cooking", "Serving"],
    shifts: [
      shift("Cooking", "Lunch", "10:00", "15:00", 1),
      shift("Serving", "Lunch", "10:00", "15:00", 1),
      shift("Cooking", "Evening", "16:00", "22:00", 1),
      shift("Serving", "Evening", "16:00", "22:00", 1),
    ],
  },
];

export const OTHER_VENUE: Venue = {
  id: "other",
  name: "Something else",
  staff: "Any other food or hospitality team",
  areas: ["Kitchen", "Floor", "Bar"],
  shifts: defaultShiftTemplates.slice(0, 2).map((item) => ({ ...item, area: "" })),
};

export function venueById(id: string): Venue | undefined {
  return [...VENUES, OTHER_VENUE].find((venue) => venue.id === id);
}
