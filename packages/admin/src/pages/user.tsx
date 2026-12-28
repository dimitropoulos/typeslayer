import { Alert, Button, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import { MAX_NAME_LENGTH, MAX_PICTURE_LENGTH, type Me } from "../../shared/api";
import { PersonAvatar } from "../components/avatar";
import { Page, Panel, QueryView } from "../components/page";
import { useMe, useSaveProfile } from "../hooks";
import { ROLE_TEXTS } from "../roles";

/** Cloudflare Access answers this one itself */
export const SIGN_OUT_URL = "/cdn-cgi/access/logout";

const PICTURE_SIZE = 192;

/** The middle of an image, as a small square JPEG */
const shrinkPicture = async (file: File) => {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE_SIZE;
  canvas.height = PICTURE_SIZE;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("No canvas");
  }
  context.drawImage(
    image,
    (image.width - side) / 2,
    (image.height - side) / 2,
    side,
    side,
    0,
    0,
    PICTURE_SIZE,
    PICTURE_SIZE,
  );
  const picture = canvas.toDataURL("image/jpeg", 0.85);
  if (picture.length > MAX_PICTURE_LENGTH) {
    throw new Error("Still too big");
  }
  return picture;
};

const ProfileForm = ({ me }: { me: Me }) => {
  const [name, setName] = useState(me.name);
  const [picture, setPicture] = useState(me.picture);
  const [pictureError, setPictureError] = useState(false);
  const { mutate, isPending, error } = useSaveProfile();
  const isChanged = name.trim() !== me.name || picture !== me.picture;

  const choosePicture = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    try {
      setPicture(await shrinkPicture(file));
      setPictureError(false);
    } catch {
      setPictureError(true);
    }
  };

  return (
    <Stack
      component="form"
      sx={{ gap: 2.5 }}
      onSubmit={event => {
        event.preventDefault();
        mutate({ name, picture });
      }}
    >
      <Stack
        direction="row"
        sx={{ gap: 2, alignItems: "center", flexWrap: "wrap" }}
      >
        <PersonAvatar person={{ ...me, name, picture }} size={96} />
        <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
          <Button component="label" variant="outlined">
            {picture ? "Change picture" : "Choose a picture"}
            <input
              hidden
              type="file"
              accept="image/*"
              onChange={event => {
                choosePicture(event.target.files?.[0]);
                // so that choosing the same file again also works
                event.target.value = "";
              }}
            />
          </Button>
          {picture && (
            <Button variant="text" onClick={() => setPicture("")}>
              Remove
            </Button>
          )}
        </Stack>
      </Stack>
      {pictureError && (
        <Alert severity="error">
          That picture doesn't work. Try another one.
        </Alert>
      )}
      <TextField
        id="name"
        label="Name"
        autoComplete="name"
        value={name}
        onChange={event => setName(event.target.value)}
        slotProps={{ htmlInput: { maxLength: MAX_NAME_LENGTH } }}
      />
      {error && <Alert severity="error">{error.message}</Alert>}
      <Button
        type="submit"
        variant="contained"
        disabled={!isChanged || isPending}
        sx={{ alignSelf: "start" }}
      >
        {isPending ? "Saving…" : isChanged ? "Save" : "Saved"}
      </Button>
    </Stack>
  );
};

export const UserPage = () => (
  <Page title="You">
    <QueryView query={useMe()}>
      {me => (
        <Stack sx={{ gap: 2, maxWidth: 560 }}>
          <Panel title="Profile" note="Others see this on the People page.">
            <ProfileForm me={me} />
          </Panel>
          <Panel title="Signing in">
            <Typography sx={{ overflowWrap: "anywhere" }}>
              {me.email}
            </Typography>
            <Typography color="textSecondary">
              {ROLE_TEXTS[me.role].title}: {ROLE_TEXTS[me.role].description}
            </Typography>
            <Button variant="outlined" href={SIGN_OUT_URL} sx={{ mt: 2 }}>
              Sign out
            </Button>
          </Panel>
        </Stack>
      )}
    </QueryView>
  </Page>
);
