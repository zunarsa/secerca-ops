import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";

function Router() {
  return <Switch>
    <Route path="/" component={Home}/>
    <Route path="/absensi" component={Home}/>
    <Route path="/stok" component={Home}/>
    <Route path="/transaksi" component={Home}/>
    <Route path="/pengeluaran" component={Home}/>
    <Route path="/cabang" component={Home}/>
    <Route path="/tim" component={Home}/>
    <Route path="/pengaturan" component={Home}/>
    <Route path="/404" component={NotFound}/>
    <Route component={NotFound}/>
  </Switch>;
}

function App() {
  return <ErrorBoundary>
    <ThemeProvider defaultTheme="light" switchable>
      <TooltipProvider>
        <Toaster/>
        <Router/>
      </TooltipProvider>
    </ThemeProvider>
  </ErrorBoundary>;
}

export default App;
