import InfoOutline from "@mui/icons-material/InfoOutlined";
import { Button, Typography } from "@mui/material";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import { Step } from "@typeslayer/common";
import { prerequisites } from "@typeslayer/docs";
import { useCallback, useState } from "react";

export const Step0Prerequisites = () => {
  const [open, setOpen] = useState(false);
  const toggleDialog = useCallback(() => {
    setOpen(prev => !prev);
  }, []);

  return (
    <Step step={0}>
      <Button
        startIcon={<InfoOutline />}
        variant="outlined"
        onClick={toggleDialog}
      >
        prerequisites
      </Button>
      <Dialog
        open={open}
        onClose={toggleDialog}
        fullWidth
        maxWidth="md"
        slotProps={{
          paper: {
            sx: {
              background: "#000000a0",
            },
          },
        }}
      >
        <DialogTitle>
          <Typography variant="h4">prerequisites</Typography>
        </DialogTitle>
        <DialogContent>{prerequisites}</DialogContent>
        <DialogActions>
          <Button onClick={toggleDialog}>Close</Button>
        </DialogActions>
      </Dialog>
    </Step>
  );
};
