import axios from "axios";
export function GoogleButton({
  setIsAuthenticated,
}: {
  setIsAuthenticated: (value: boolean) => void;
}) {
  const handleGoogleLogin = async () => {
    const response = await axios.get("http://localhost:3000/auth/google");
    console.log(response);
    window.location.href = response.data.authUrl;
    setIsAuthenticated(true);
  };
  return (
    <button
      onClick={handleGoogleLogin}
      className="bg-white text-black border rounded-lg px-3 py-4 cursor-pointer"
    >
      Sign In with Google
    </button>
  );
}
