import * as React from "react";
import { Box, Typography } from "@mui/material";
import { DashboardMenuItem, Menu as RaMenu, MenuProps, useSidebarState } from "react-admin";

const Menu = ({ dense = false }: MenuProps) => {
  const [open] = useSidebarState();
  const headingSx = {
    px: 2,
    pt: 2,
    pb: 0.5,
    color: "text.secondary",
    fontSize: "0.7rem",
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
  };

  return (
    <Box sx={{ width: open ? 220 : 56, py: 1 }}>
      <RaMenu dense={dense}>
        <DashboardMenuItem />
        {open && <Typography component="div" sx={headingSx}>Web</Typography>}
        <RaMenu.ResourceItem name="users" />
        <RaMenu.ResourceItem name="templates" />
        <RaMenu.ResourceItem name="pricing" />
        <RaMenu.ResourceItem name="payments" />
        {open && <Typography component="div" sx={headingSx}>Mobile</Typography>}
        <RaMenu.ResourceItem name="mobile-users" />
        <RaMenu.ResourceItem name="mobile-documents" />
        <RaMenu.ResourceItem name="mobile-applications" />
        <RaMenu.ResourceItem name="mobile-releases" />
        <RaMenu.ResourceItem name="mobile-config" />
        <RaMenu.ResourceItem name="mobile-bug-reports" />
        <RaMenu.ResourceItem name="mobile-audit-logs" />
      </RaMenu>
    </Box>
  );
};

export default Menu;
