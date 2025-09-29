import axios from "axios";
import { useState } from "react";

interface TimeSlot {
  from: string; // "14:00"
  to: string; // "15:00"
}

interface MeetingForm {
  title: string;
  date: string;
  timeSlot: TimeSlot; // ✅ Now object instead of string
}

function MeetingDetails() {
  const [formData, setFormData] = useState<MeetingForm>({
    title: "",
    date: "",
    timeSlot: {
      from: "",
      to: "",
    },
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [responseMessage, setResponseMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error" | null>(
    null
  );
  const handleTimeChange = (type: "from" | "to", value: string) => {
    setFormData((prev) => ({
      ...prev,
      timeSlot: {
        ...prev.timeSlot,
        [type]: value,
      },
    }));
  };
  const validateTimeSlot = (timeSlot: TimeSlot): string | null => {
    if (!timeSlot.from || !timeSlot.to) {
      return "Please select both start and end times";
    }

    const fromTime = new Date(`2000-01-01T${timeSlot.from}:00`);
    const toTime = new Date(`2000-01-01T${timeSlot.to}:00`);

    if (fromTime >= toTime) {
      return "End time must be after start time";
    }

    const diffHours =
      (toTime.getTime() - fromTime.getTime()) / (1000 * 60 * 60);
    if (diffHours > 8) {
      return "Meeting cannot be longer than 8 hours";
    }

    return null; // Valid
  };
  const calculateDuration = (from: string, to: string): string => {
    const fromTime = new Date(`2000-01-01T${from}:00`);
    const toTime = new Date(`2000-01-01T${to}:00`);
    const diffMinutes = (toTime.getTime() - fromTime.getTime()) / (1000 * 60);

    const hours = Math.floor(diffMinutes / 60);
    const minutes = diffMinutes % 60;

    if (hours === 0) return `${minutes} minutes`;
    if (minutes === 0) return `${hours} hour${hours > 1 ? "s" : ""}`;
    return `${hours}h ${minutes}m`;
  };

  const handleSubmit = async () => {
    // Validate before sending
    const validationError = validateTimeSlot(formData.timeSlot);
    if (validationError) {
      setMessageType("error");
      setResponseMessage(validationError);
      return;
    }

    setIsSubmitting(true);
    setResponseMessage("");

    try {
      const response = await axios.post(
        "http://localhost:3000/api/schedule-meeting",
        {
          title: formData.title, // "Team Meeting"
          date: formData.date, // "2025-10-15"
          timeSlot: {
            // ✅ New object format
            from: formData.timeSlot.from, // "14:00"
            to: formData.timeSlot.to, // "15:00"
          },
        },
        {
          headers: {
            "Content-Type": "application/json",
          },
          withCredentials: true, // ✅ ensures cookies/session are sent
        }
      );
      // const data = await response.json();
      console.log(response);
      alert(response.data.message);
      setResponseMessage(response.data.message);
      if (response.status === 200) {
        setMessageType("success");
      } else {
        setMessageType("error");
      }
    } catch (error) {
      console.error("Error:", error);
      setMessageType("error");
      const errorMessage =
        "Cannot schedule for this date and slot as you already have another meet";
      setResponseMessage(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };
  return (
    <div className="space-y-6 mt-20">
      {/* Meeting Title */}
      <div>
        <label className="block text-sm font-medium text-gray-100 mb-2">
          Meeting Title
        </label>
        <input
          type="text"
          value={formData.title}
          onChange={(e) =>
            setFormData((prev) => ({ ...prev, title: e.target.value }))
          }
          placeholder="e.g., Team Standup"
          className="w-full px-3 py-2 border border-gray-300 rounded-md"
        />
      </div>

      {/* Date */}
      <div>
        <label className="block text-sm font-medium text-gray-100 mb-2">
          Date
        </label>
        <input
          type="date"
          value={formData.date}
          onChange={(e) =>
            setFormData((prev) => ({ ...prev, date: e.target.value }))
          }
          min={new Date().toISOString().split("T")[0]}
          className="w-full px-3 py-2 border border-gray-300 rounded-md"
        />
      </div>

      {/* ✅ NEW: Separate From/To Time Inputs */}
      <div>
        <label className="block text-sm font-medium text-gray-100 mb-2">
          Time Slot
        </label>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-gray-100 mb-1">From</label>
            <input
              type="time"
              value={formData.timeSlot.from}
              onChange={(e) => handleTimeChange("from", e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-100 mb-1">To</label>
            <input
              type="time"
              value={formData.timeSlot.to}
              onChange={(e) => handleTimeChange("to", e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            />
          </div>
        </div>
        {formData.timeSlot.from && formData.timeSlot.to && (
          <p className="text-xs text-gray-200 mt-1">
            Duration:{" "}
            {calculateDuration(formData.timeSlot.from, formData.timeSlot.to)}
          </p>
        )}
      </div>

      {/* Submit Button */}
      <button
        onClick={handleSubmit}
        disabled={isSubmitting}
        className="bg-blue-500 text-white px-4 py-2 rounded-md"
      >
        {isSubmitting ? "Scheduling..." : "Schedule Meeting"}
      </button>
      {responseMessage && (
        <p
          className={`text-md ${
            messageType === "success" ? "text-green-500" : "text-red-500"
          }`}
        >
          {responseMessage}
        </p>
      )}
    </div>
  );
}

export default MeetingDetails;
