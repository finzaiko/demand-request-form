export const PRIORITIES = [
  { id: "P1", value: "P1/Critical" },
  { id: "P2", value: "P2/High" },
  { id: "P3", value: "P3/Medium" },
  { id: "P4", value: "P4/Low" },
];

export const STATUSES = [
  { id: "draft", value: "Draft" },
  { id: "published", value: "Published" },
  { id: "in_progress", value: "In Progress" },
  { id: "on_hold", value: "On Hold" },
  { id: "done", value: "Done" },
  { id: "cancelled", value: "Cancelled" },
];

export const REQUEST_TYPES = [
  { id: "new_software", value: "New Software" },
  { id: "new_feature", value: "New Feature" },
  { id: "enhancement", value: "Enhancement" },
  { id: "bug_fix", value: "Bug Fix" },
  { id: "other", value: "Other" },
];

export const ATTACHMENT_FIELDS = ["general", "as_is", "to_be", "impact"] as const;

export const ids = (list: { id: string }[]) => list.map((x) => x.id);
