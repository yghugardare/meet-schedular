import { useEffect, useState } from "react";
import { GoogleButton } from "./components/GoogleButton";
import axios from "axios";
import MeetingDetails from "./components/MeetingDetails";

function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState<{
    name: string;
    email: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    checkAuthStatus();

    const urlParams = new URLSearchParams(window.location.search);
    const authStatus = urlParams.get("auth");
    if (authStatus === "success") {
      window.history.replaceState({}, document.title, "/");
    } else if (authStatus === "error") {
      alert("Authentication failed");
      window.history.replaceState({}, document.title, "/");
    }
  }, []);
  const checkAuthStatus = async () => {
    // setIsLoading(true);
    try {
      const response = await axios.get("http://localhost:3000/auth/user", {
        withCredentials: true, // to send cookies
      });
      if (response.status === 200) {
        setIsAuthenticated(true);
        setUser(response.data.user);
      }
    } catch (error) {
      console.log(error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      setIsLoggingOut(true);
      const response = await axios.post(
        "http://localhost:3000/auth/logout",
        {},
        {
          withCredentials: true,
        }
      );
      // console.log(response);
      console.log(response.data.message);
      setUser(null);
      setIsAuthenticated(false);
      window.location.reload();
    } catch (error) {
      console.log(error);
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <section className="bg-slate-800 h-screen w-full text-white px-4 py-8">
      <h1 className="text-4xl text-center">Meet schedular</h1>
      {isLoading && <div>Loading...</div>}
      {isAuthenticated ? (
        <>
          <h2 className="text-2xl text-center my-12">Hello {user?.email}</h2>
          <button
            onClick={handleLogout}
            className="bg-gray-100 text-neutral-800 text-md px-4 py-2 absolute top-7 right-10 rounded-md"
          >
            {isLoggingOut ? "Logging out..." : "Logout"}
          </button>
          <MeetingDetails />
        </>
      ) : (
        <div className="flex justify-center mt-20">
          <GoogleButton setIsAuthenticated={setIsAuthenticated} />
        </div>
      )}
    </section>
  );
}

export default App;
