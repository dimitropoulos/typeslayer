import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { type ReactNode, useState } from "react";
import {
  type AccessState,
  isRole,
  type Me,
  type PeopleResponse,
  type Person,
  ROLES,
  type Role,
} from "../../shared/api";
import { PersonAvatar } from "../components/avatar";
import { Page, Panel, QueryView } from "../components/page";
import { useChangePeople, useMe, usePeople } from "../hooks";
import { ROLE_TEXTS } from "../roles";
import { formatAgo } from "../utils";

type Change = ReturnType<typeof useChangePeople>;

const RoleSelect = ({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: Role;
  onChange: (role: Role) => void;
  disabled?: boolean;
}) => (
  <Select
    value={value}
    disabled={disabled}
    disableUnderline
    inputProps={{ "aria-label": label }}
    onChange={event => {
      const role: unknown = event.target.value;
      if (isRole(role)) {
        onChange(role);
      }
    }}
  >
    {ROLES.map(role => (
      <MenuItem key={role} value={role}>
        {ROLE_TEXTS[role].title}
      </MenuItem>
    ))}
  </Select>
);

const AccessAlert = ({
  access,
  change: { mutate, isPending },
}: {
  access: AccessState;
  change: Change;
}) => {
  if (access.kind === "same") {
    return null;
  }
  if (access.kind === "manual") {
    return (
      <Alert severity="info">
        this site can't change Cloudflare Access yet. so whoever you add here
        also has to be added to the policy “TypeSlayer admins” in Cloudflare.
        removing somebody here is enough to lock them out.
      </Alert>
    );
  }
  let text: ReactNode;
  if (access.kind === "failed") {
    text = `Cloudflare Access couldn't be checked or changed: ${access.message}`;
  } else {
    const { missing, extra } = access;
    text = (
      <>
        Cloudflare Access has a different list.
        {missing.length > 0 && ` It doesn't let in ${missing.join(", ")}.`}
        {extra.length > 0 &&
          ` It still knows ${extra.join(", ")}, but they can't see anything here.`}
      </>
    );
  }
  return (
    <Alert
      severity="warning"
      sx={{ overflowWrap: "anywhere" }}
      action={
        <Button
          size="small"
          variant="text"
          disabled={isPending}
          onClick={() => mutate({ kind: "sync" })}
        >
          update Access
        </Button>
      }
    >
      {text}
    </Alert>
  );
};

const PersonRow = ({
  person,
  me,
  change: { mutate, isPending },
}: {
  person: Person;
  me: Me;
  change: Change;
}) => {
  const [isRemoving, setIsRemoving] = useState(false);
  const { email, name, role, lastSeenAt } = person;
  const isMe = email === me.email;
  return (
    <Stack
      component="li"
      direction="row"
      sx={{
        gap: 1.5,
        py: 1.5,
        alignItems: "center",
        flexWrap: "wrap",
        borderTop: 1,
        borderColor: "divider",
        "&:first-of-type": { borderTop: 0, pt: 0 },
      }}
    >
      <PersonAvatar person={person} size={40} />
      <Box sx={{ flex: "1 1 170px", minWidth: 0 }}>
        <Typography sx={{ overflowWrap: "anywhere" }}>
          {name || email}
          {isMe && (
            <Typography component="span" color="textSecondary">
              {" "}
              (you)
            </Typography>
          )}
        </Typography>
        <Typography
          variant="body2"
          color="textSecondary"
          sx={{ overflowWrap: "anywhere" }}
        >
          {name && `${email} · `}
          {lastSeenAt === null
            ? "never been here"
            : `last here ${formatAgo(lastSeenAt)}`}
        </Typography>
      </Box>
      {me.role === "owner" && !isMe ? (
        <Stack direction="row" sx={{ gap: 1, alignItems: "center" }}>
          <RoleSelect
            label={`role of ${email}`}
            value={role}
            disabled={isPending}
            onChange={newRole => mutate({ kind: "role", email, role: newRole })}
          />
          <Button
            variant="outlined"
            disabled={isPending}
            onClick={() => setIsRemoving(true)}
          >
            remove
          </Button>
        </Stack>
      ) : (
        <Typography color="textSecondary">{ROLE_TEXTS[role].title}</Typography>
      )}

      <Dialog open={isRemoving} onClose={() => setIsRemoving(false)}>
        <DialogTitle>remove {name || email}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            they can't see anything here anymore, right away. you can add them
            again later.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button variant="text" onClick={() => setIsRemoving(false)}>
            cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              setIsRemoving(false);
              mutate({ kind: "remove", email });
            }}
          >
            remove
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
};

const AddPerson = ({ change: { mutate, isPending } }: { change: Change }) => {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  return (
    <Panel
      title="add somebody"
      note={ROLES.map(
        key => `${ROLE_TEXTS[key].title}: ${ROLE_TEXTS[key].description}`,
      ).join(" ")}
    >
      <Stack
        component="form"
        direction="row"
        sx={{ gap: 2, flexWrap: "wrap", alignItems: "end" }}
        onSubmit={event => {
          event.preventDefault();
          mutate(
            { kind: "add", email, role },
            { onSuccess: () => setEmail("") },
          );
        }}
      >
        <TextField
          id="email"
          label="email address"
          type="email"
          required
          autoComplete="off"
          value={email}
          onChange={event => setEmail(event.target.value)}
          helperText="the one they sign in with, for example with Google."
          sx={{ flex: "1 1 240px" }}
        />
        <RoleSelect label="role" value={role} onChange={setRole} />
        <Button type="submit" variant="contained" disabled={isPending}>
          add
        </Button>
      </Stack>
    </Panel>
  );
};

const PeopleView = ({
  me,
  people: { people, access },
}: {
  me: Me;
  people: PeopleResponse;
}) => {
  const change = useChangePeople();
  return (
    <Stack sx={{ gap: 2, maxWidth: 800 }}>
      {change.error && <Alert severity="error">{change.error.message}</Alert>}
      {access && <AccessAlert access={access} change={change} />}
      <Panel title="who has access">
        <Box component="ul" sx={{ m: 0, p: 0 }}>
          {people.map(person => (
            <PersonRow
              key={person.email}
              person={person}
              me={me}
              change={change}
            />
          ))}
        </Box>
      </Panel>
      {me.role === "owner" && <AddPerson change={change} />}
    </Stack>
  );
};

export const PeoplePage = () => {
  const { data: me } = useMe();
  return (
    <Page title="People">
      <QueryView query={usePeople()}>
        {people => (me ? <PeopleView me={me} people={people} /> : null)}
      </QueryView>
    </Page>
  );
};
